const fs = require("fs");
const path = require("path");

const DATA_PATH = path.join(__dirname, "..", "data", "scripts.json");

function parseFountainServer(rawText = "") {
  const SLUG_RE = /^(INT\.|EXT\.|EST\.|INT\.\/EXT\.|I\/E\.)\s*.*/i;
  const TRANS_RE = /^([A-Z\s]+TO:|FADE IN:|FADE OUT\.|CUT TO BLACK\.)$/;

  const lines = rawText.split(/\r?\n/);
  const blocks = [];
  const scenes = [];
  const charCounts = new Map();

  let currentScene = null;
  let lineCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;

    lineCount++;
    const page = Math.max(1, Math.ceil(lineCount / 55));

    if (SLUG_RE.test(trimmed)) {
      const num = scenes.length + 1;
      currentScene = {
        id: `scene-${num}`,
        number: num,
        slugline: trimmed.toUpperCase(),
        page,
        setting: /^INT/i.test(trimmed) ? "INTERIOR" : "EXTERIOR",
        timeOfDay: /NIGHT|DUSK|MIDNIGHT/i.test(trimmed) ? "NIGHT" : "DAY",
        characters: [],
        rawLines: [],
        act:
          page <= 30
            ? "ACT I"
            : page <= 60
            ? "ACT II-A"
            : page <= 90
            ? "ACT II-B"
            : "ACT III",
      };
      scenes.push(currentScene);
      blocks.push({
        id: `b-${i}-${num}`,
        type: "slugline",
        text: trimmed.toUpperCase(),
        sceneNumber: num,
        page,
      });
      continue;
    }

    if (TRANS_RE.test(trimmed)) {
      blocks.push({
        id: `b-${i}`,
        type: "transition",
        text: trimmed.toUpperCase(),
        sceneNumber: currentScene ? currentScene.number : 1,
        page,
      });
      continue;
    }

    if (trimmed.startsWith("(") && trimmed.endsWith(")")) {
      blocks.push({
        id: `b-${i}`,
        type: "parenthetical",
        text: trimmed,
        sceneNumber: currentScene ? currentScene.number : 1,
        page,
      });
      continue;
    }

    const prevEmpty = i === 0 || lines[i - 1].trim() === "";
    const nextLine = i + 1 < lines.length ? lines[i + 1].trim() : "";
    const isAllCaps =
      trimmed === trimmed.toUpperCase() &&
      /[A-Z]/.test(trimmed) &&
      trimmed.length <= 42;

    if (prevEmpty && isAllCaps && nextLine.length > 0) {
      const cleanName = trimmed.replace(/\s*\(.*?\)\s*/g, "").trim();
      charCounts.set(cleanName, (charCounts.get(cleanName) || 0) + 1);
      if (currentScene && !currentScene.characters.includes(cleanName)) {
        currentScene.characters.push(cleanName);
      }
      blocks.push({
        id: `b-${i}`,
        type: "character",
        text: trimmed,
        characterName: cleanName,
        sceneNumber: currentScene ? currentScene.number : 1,
        page,
      });
      continue;
    }

    const prevBlock = blocks[blocks.length - 1];
    if (
      prevBlock &&
      (prevBlock.type === "character" ||
        prevBlock.type === "parenthetical" ||
        prevBlock.type === "dialogue")
    ) {
      if (currentScene) currentScene.rawLines.push(trimmed);
      blocks.push({
        id: `b-${i}`,
        type: "dialogue",
        text: trimmed,
        speaker: prevBlock.characterName || prevBlock.speaker || "CHARACTER",
        sceneNumber: currentScene ? currentScene.number : 1,
        page,
      });
      continue;
    }

    if (currentScene) currentScene.rawLines.push(trimmed);
    blocks.push({
      id: `b-${i}`,
      type: "action",
      text: trimmed,
      sceneNumber: currentScene ? currentScene.number : 1,
      page,
    });
  }

  const totalPages = Math.max(1, Math.ceil(lineCount / 55));
  const characters = Array.from(charCounts.entries())
    .map(([name, dialogueBlocks]) => ({ name, dialogueBlocks }))
    .sort((a, b) => b.dialogueBlocks - a.dialogueBlocks);

  return {
    blocks,
    scenes,
    characters,
    stats: {
      totalPages,
      estimatedMinutes: totalPages,
      sceneCount: scenes.length,
      wordCount: rawText.trim() ? rawText.trim().split(/\s+/).length : 0,
      lineCount,
    },
  };
}

function readScripts() {
  try {
    if (!fs.existsSync(DATA_PATH)) {
      fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
      fs.writeFileSync(DATA_PATH, "[]", "utf-8");
      return [];
    }
    const raw = fs.readFileSync(DATA_PATH, "utf-8").trim();
    if (!raw) {
      fs.writeFileSync(DATA_PATH, "[]", "utf-8");
      return [];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    fs.writeFileSync(DATA_PATH, "[]", "utf-8");
    return [];
  }
}

function writeScripts(list) {
  fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
  fs.writeFileSync(DATA_PATH, JSON.stringify(list, null, 2), "utf-8");
}

function enrichScript(script) {
  return {
    ...script,
    parsed: parseFountainServer(script.content || ""),
  };
}

module.exports = {
  readScripts,
  writeScripts,
  enrichScript,
  parseFountainServer,
};