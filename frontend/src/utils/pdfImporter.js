import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const SLUG_RE = /^(INT\.|EXT\.|EST\.|INT\.\/EXT\.|I\/E\.)\s*.*/i;
const TRANS_RE = /^([A-Z\s]+TO:|FADE IN:|FADE OUT\.|CUT TO BLACK\.)$/;
const ACT_LINE_RE = /^ACT\s+(?:ONE|TWO|THREE|FOUR|I{1,3}|IV|1|2|3|4)(?:\s*[-–:]\s*[AB])?$/i;
const PAGE_NUM_RE = /^\d+\.?$/;
const SCENE_NUM_RE = /^\d+[A-Z]?$/i;

function groupPageItemsIntoLines(items, pageHeight) {
  const rows = [];

  for (const item of items) {
    const rawStr = String(item.str || "");
    if (!rawStr.trim()) continue;

    const x = item.transform[4];
    const y = item.transform[5];
    const width = Number(item.width) || 0;

    // Skip running page numbers in top/bottom margins
    if ((y > pageHeight - 62 || y < 52) && PAGE_NUM_RE.test(rawStr.trim())) {
      continue;
    }

    // Group fragments sharing the same horizontal baseline (within 3.5pt)
    let row = rows.find((r) => Math.abs(r.y - y) <= 3.5);
    if (!row) {
      row = { y, parts: [] };
      rows.push(row);
    }
    row.parts.push({ x, width, str: rawStr });
  }

  // Sort top-to-bottom on page
  rows.sort((a, b) => b.y - a.y);

  const lines = [];

  for (const row of rows) {
    row.parts.sort((a, b) => a.x - b.x);

    // Strip shooting-script scene numbers in outer left/right margins
    let parts = [...row.parts];
    if (
      parts.length > 1 &&
      parts[0].x < 85 &&
      SCENE_NUM_RE.test(parts[0].str.trim())
    ) {
      parts.shift();
    }
    if (
      parts.length > 1 &&
      parts[parts.length - 1].x > 490 &&
      SCENE_NUM_RE.test(parts[parts.length - 1].str.trim())
    ) {
      parts.pop();
    }

    if (!parts.length) continue;

    const minX = parts[0].x;
    let combined = "";

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (i === 0) {
        combined = part.str.trimStart();
        continue;
      }
      const prev = parts[i - 1];
      const prevEnd = prev.x + prev.width;
      const gap = prev.width > 0 ? part.x - prevEnd : 4;

      // Preserve kerning without injecting spaces inside split words
      if (gap < 1.5) {
        combined += part.str;
      } else {
        combined += ` ${part.str.trimStart()}`;
      }
    }

    const text = combined.replace(/\s+/g, " ").trim();
    if (!text || text === "(MORE)") continue;

    lines.push({ x: minX, y: row.y, text });
  }

  return lines;
}

function detectBaseLeftMargin(allLines) {
  const candidates = allLines
    .filter((l) => l.x >= 45 && l.x <= 160)
    .map((l) => l.x);

  if (!candidates.length) return 108; // Standard 1.5" Hollywood left margin

  // Cluster X coordinates within 6pt buckets and select the leftmost body column
  const buckets = [];
  for (const x of candidates) {
    let bucket = buckets.find((b) => Math.abs(b.center - x) <= 6);
    if (!bucket) {
      bucket = { center: x, values: [] };
      buckets.push(bucket);
    }
    bucket.values.push(x);
    bucket.center =
      bucket.values.reduce((sum, v) => sum + v, 0) / bucket.values.length;
  }

  buckets.sort((a, b) => a.center - b.center);
  const significant = buckets.find((b) => b.values.length >= 2) || buckets[0];
  return significant.center;
}

function classifyLine(line, baseX) {
  const offset = line.x - baseX;
  const text = line.text;
  const isAllCaps = text === text.toUpperCase() && /[A-Z]/.test(text);

  if (ACT_LINE_RE.test(text)) {
    return "act-marker";
  }

  if (SLUG_RE.test(text)) {
    return "slugline";
  }

  if (
    TRANS_RE.test(text) ||
    (isAllCaps && offset >= 220 && text.endsWith(":"))
  ) {
    return "transition";
  }

  if (text.startsWith("(") && text.endsWith(")") && offset >= 65) {
    return "parenthetical";
  }

  if (isAllCaps && text.length <= 42 && offset >= 115 && offset <= 235) {
    return "character";
  }

  if (offset >= 42 && offset < 135) {
    return "dialogue";
  }

  return "action";
}

function classifyLinesWithDialogueContext(lines, baseX) {
  const rough = lines.map((line) => ({ ...line, type: classifyLine(line, baseX) }));
  let speakerIsActive = false;

  return rough.map((line, index) => {
    const previous = rough[index - 1];
    const next = rough[index + 1];
    const previousGap = previous && previous.page === line.page
      ? previous.y - line.y
      : Number.POSITIVE_INFINITY;
    const nextGap = next && next.page === line.page
      ? line.y - next.y
      : Number.POSITIVE_INFINITY;

    if (["slugline", "transition", "act-marker"].includes(line.type)) {
      speakerIsActive = false;
      return line;
    }

    if (line.type === "character" && speakerIsActive && previousGap > 0 && previousGap <= 20) {
      return { ...line, type: "dialogue" };
    }

    if (line.type === "character") {
      const nextOffset = next ? next.x - baseX : Number.POSITIVE_INFINITY;
      const hasDialogueCueBelow = Boolean(
        next && next.page === line.page && nextGap > 0 && nextGap <= 20 &&
        ["dialogue", "action"].includes(next.type) && nextOffset >= 25 && nextOffset < 145
      );
      const hasCueSpacingAbove = !previous || previous.page !== line.page || previous.type === "slugline" || previousGap >= 17;
      if (hasDialogueCueBelow && hasCueSpacingAbove) {
        speakerIsActive = true;
        return line;
      }
      speakerIsActive = false;
      return { ...line, type: "action" };
    }

    if (line.type === "parenthetical") {
      if (speakerIsActive && previousGap > 0 && previousGap <= 20) return line;
      speakerIsActive = false;
      return { ...line, type: "action" };
    }

    if (line.type === "dialogue") {
      if (speakerIsActive && previousGap > 0 && previousGap <= 20) return line;
      speakerIsActive = false;
      return { ...line, type: "action" };
    }

    speakerIsActive = false;
    return line;
  });
}

function mergeWrappedLines(classifiedLines) {
  const blocks = [];

  for (const line of classifiedLines) {
    const prev = blocks[blocks.length - 1];
    const dy = prev && prev.page === line.page ? prev.lastY - line.y : 999;

    // Join consecutive wrapped lines belonging to the same Action or Dialogue block
    const isWrappable =
      (line.type === "action" || line.type === "dialogue") &&
      prev &&
      prev.type === line.type &&
      dy > 0 &&
      dy <= 18.5;

    if (isWrappable) {
      prev.text = prev.text.endsWith("-")
        ? `${prev.text}${line.text}`
        : `${prev.text} ${line.text}`;
      prev.lastY = line.y;
    } else {
      blocks.push({
        type: line.type,
        text: line.text,
        page: line.page,
        lastY: line.y,
      });
    }
  }

  return blocks;
}

function serializeBlocksToFountain(blocks) {
  const out = [];

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const prev = i > 0 ? blocks[i - 1] : null;

    if (b.type === "slugline" || b.type === "transition") {
      out.push("", b.text.toUpperCase(), "");
    } else if (b.type === "character") {
      out.push("", b.text.toUpperCase());
    } else if (b.type === "parenthetical") {
      if (!prev || (prev.type !== "character" && prev.type !== "dialogue")) {
        out.push("");
      }
      out.push(b.text);
    } else if (b.type === "dialogue") {
      if (
        !prev ||
        (prev.type !== "character" &&
          prev.type !== "parenthetical" &&
          prev.type !== "dialogue")
      ) {
        out.push("");
      }
      out.push(b.text);
    } else {
      // Action block: surround with blank lines so ALL CAPS action never masquerades as a cue
      const shouldForceAction =
        b.type === "action" &&
        b.text.trim() === b.text.trim().toLocaleUpperCase() &&
        /\p{L}/u.test(b.text) &&
        b.text.trim().length <= 42;
      out.push("", `${shouldForceAction ? "!" : ""}${b.text}`, "");
    }
  }

  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export async function extractFountainFromPdf(arrayBuffer) {
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  const allLines = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();
    const pageLines = groupPageItemsIntoLines(
      textContent.items,
      viewport.height
    );

    for (const line of pageLines) {
      allLines.push({ ...line, page: pageNum });
    }
  }

  const baseX = detectBaseLeftMargin(allLines);
  const classified = classifyLinesWithDialogueContext(allLines, baseX);

  const mergedBlocks = mergeWrappedLines(classified);
  return serializeBlocksToFountain(mergedBlocks);
}
