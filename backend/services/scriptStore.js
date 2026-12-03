const fs = require("fs");
const path = require("path");

const DATA_PATH = path.join(__dirname, "..", "data", "scripts.json");

function parseActMarker(text) {
  const match = String(text || "").trim().toUpperCase().replace(/[:.]$/, "").match(/^ACT\s+(ONE|TWO|THREE|FOUR|I{1,3}|IV|1|2|3|4)(?:\s*[-–:]\s*(A|B))?$/);
  if (!match) return null;
  const number = ({ ONE: 1, TWO: 2, THREE: 3, FOUR: 4, I: 1, II: 2, III: 3, IV: 4, "1": 1, "2": 2, "3": 3, "4": 4 })[match[1]];
  if (number === 1) return "ACT I";
  if (number === 2) return match[2] === "B" ? "ACT II-B" : "ACT II-A";
  if (number === 3) return "ACT III";
  return "ACT IV";
}

function assignInferredActs(scenes, totalPages) {
  if (scenes.length < 2) return;
  const lastPage = Math.max(totalPages, scenes[scenes.length - 1].page, 1);
  scenes.forEach((scene, index) => {
    const progress = lastPage > 1
      ? (scene.page - 1) / (lastPage - 1)
      : index / (scenes.length - 1);
    scene.act = progress < 0.25 ? "ACT I"
      : progress < 0.5 ? "ACT II-A"
        : progress < 0.75 ? "ACT II-B" : "ACT III";
  });
}

function parseFountainServer(rawText = "") {
  const SLUG_RE = /^(INT\.|EXT\.|EST\.|INT\.\/EXT\.|I\/E\.)\s*.*/i;
  const TRANS_RE = /^([A-Z\s]+TO:|FADE IN:|FADE OUT\.|CUT TO BLACK\.)$/;

  const lines = rawText.split(/\r?\n/);
  const blocks = [];
  const scenes = [];
  const charCounts = new Map();

  let currentScene = null;
  let currentAct = "ACT I";
  const explicitActs = new Set();
  let lineCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;

    if (trimmed.startsWith("!")) {
      lineCount++;
      const forcedText = trimmed.slice(1).trimStart();
      const page = Math.max(1, Math.ceil(lineCount / 55));
      const actMarker = parseActMarker(forcedText);
      if (actMarker) {
        currentAct = actMarker;
        explicitActs.add(actMarker);
      }
      blocks.push({
        id: `b-${i}-forced-action`,
        type: "action",
        text: forcedText,
        sceneNumber: currentScene ? currentScene.number : 1,
        page,
      });
      if (currentScene) currentScene.rawLines.push(forcedText);
      continue;
    }

    lineCount++;
    const page = Math.max(1, Math.ceil(lineCount / 55));

    const actMarker = parseActMarker(trimmed);
    if (actMarker) {
      currentAct = actMarker;
      explicitActs.add(actMarker);
      blocks.push({
        id: `b-${i}-act`,
        type: "action",
        text: trimmed,
        sceneNumber: currentScene ? currentScene.number : 1,
        page,
      });
      continue;
    }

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
        act: currentAct,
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
      !prevEmpty &&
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
  if (explicitActs.size < 2) assignInferredActs(scenes, totalPages);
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
