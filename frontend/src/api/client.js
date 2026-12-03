const API_BASE = "http://localhost:5000/api";
const STORAGE_SCRIPTS_KEY = "kinofoil_local_scripts_v2";
const STORAGE_ACTIVE_ID_KEY = "kinofoil_active_script_id";
const STORAGE_SETTINGS_KEY = "kinofoil_studio_settings_v4";
const STORAGE_GEN_USAGE_KEY = "kinofoil_generation_usage_v1";
const STORAGE_SNAPSHOTS_KEY = "kinofoil_draft_snapshots_v1";

const DEFAULT_STUDIO_SETTINGS = {
  maxGenerationsPerScript: 5,
  sceneScopedOnly: true,
  realtimeLinter: true,
  autoCapitalize: true,
  spellcheck: true,
  scriptFontSize: 15,
  autosaveDelayMs: 300,
};

export const DEFAULT_TITLE_PAGE = {
  title: "",
  credit: "Written by",
  author: "",
  source: "",
  draftDate: "",
  contact: "",
};

export function applyVisualSettings(settings) {
  const s = settings || getAiConfig();
  if (typeof document !== "undefined") {
    document.documentElement.style.setProperty(
      "--script-font-size",
      `${Number(s.scriptFontSize) || 15}px`
    );
  }
}

export function getAiConfig() {
  try {
    const saved = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!saved) return DEFAULT_STUDIO_SETTINGS;
    return { ...DEFAULT_STUDIO_SETTINGS, ...JSON.parse(saved) };
  } catch {
    return DEFAULT_STUDIO_SETTINGS;
  }
}

export function saveAiConfig(config) {
  const merged = { ...DEFAULT_STUDIO_SETTINGS, ...config };
  localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(merged));
  applyVisualSettings(merged);
  return merged;
}

export function getScriptGenerationUsage(scriptId) {
  const limit = Number(getAiConfig().maxGenerationsPerScript) || 5;
  try {
    const raw = localStorage.getItem(STORAGE_GEN_USAGE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    const used = Number(map[scriptId]) || 0;
    return { used, limit, remaining: Math.max(0, limit - used) };
  } catch {
    return { used: 0, limit, remaining: limit };
  }
}

function incrementScriptGenerationUsage(scriptId) {
  try {
    const raw = localStorage.getItem(STORAGE_GEN_USAGE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[scriptId] = (Number(map[scriptId]) || 0) + 1;
    localStorage.setItem(STORAGE_GEN_USAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

/* Priority 3: Draft Snapshots */
export function getDraftSnapshots(scriptId) {
  try {
    const raw = localStorage.getItem(STORAGE_SNAPSHOTS_KEY);
    const all = raw ? JSON.parse(raw) : {};
    return Array.isArray(all[scriptId]) ? all[scriptId] : [];
  } catch {
    return [];
  }
}

export function saveDraftSnapshot(scriptId, label, content, stats) {
  try {
    const raw = localStorage.getItem(STORAGE_SNAPSHOTS_KEY);
    const all = raw ? JSON.parse(raw) : {};
    const list = Array.isArray(all[scriptId]) ? all[scriptId] : [];
    const entry = {
      id: `snap-${Date.now()}`,
      label: label.trim() || `Snapshot ${list.length + 1}`,
      createdAt: new Date().toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }),
      pages: stats?.totalPages || 1,
      words: stats?.wordCount || 0,
      content,
    };
    all[scriptId] = [entry, ...list].slice(0, 25);
    localStorage.setItem(STORAGE_SNAPSHOTS_KEY, JSON.stringify(all));
    return all[scriptId];
  } catch {
    return [];
  }
}

export function deleteDraftSnapshot(scriptId, snapshotId) {
  try {
    const raw = localStorage.getItem(STORAGE_SNAPSHOTS_KEY);
    const all = raw ? JSON.parse(raw) : {};
    const list = Array.isArray(all[scriptId]) ? all[scriptId] : [];
    all[scriptId] = list.filter((s) => s.id !== snapshotId);
    localStorage.setItem(STORAGE_SNAPSHOTS_KEY, JSON.stringify(all));
    return all[scriptId];
  } catch {
    return [];
  }
}

export function getLastActiveScriptId() {
  return localStorage.getItem(STORAGE_ACTIVE_ID_KEY) || "";
}

export function setLastActiveScriptId(id) {
  if (id) localStorage.setItem(STORAGE_ACTIVE_ID_KEY, id);
}

/* Client-side Fountain AST parser (supports notes, synopses, dual dialogue) */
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

export function parseFountainClient(rawText = "") {
  const SLUG_RE = /^(INT\.|EXT\.|EST\.|INT\.\/EXT\.|I\/E\.)\s*.*/i;
  const TRANS_RE = /^([A-Z\s]+TO:|FADE IN:|FADE OUT\.|CUT TO BLACK\.)$/;

  const lines = rawText.split(/\r?\n/);
  const blocks = [];
  const scenes = [];
  const charCounts = new Map();
  const locationsSet = new Set();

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

    // Priority 6: Non-printing Fountain note [[...]]
    if (trimmed.startsWith("[[") && trimmed.endsWith("]]")) {
      blocks.push({
        id: `b-${i}-note`,
        type: "note",
        text: trimmed.slice(2, -2).trim(),
        sceneNumber: currentScene ? currentScene.number : 1,
        page: Math.max(1, Math.ceil(Math.max(1, lineCount) / 55)),
      });
      continue;
    }

    // Priority 6: Non-printing Fountain synopsis (= ...)
    if (trimmed.startsWith("=")) {
      blocks.push({
        id: `b-${i}-syn`,
        type: "synopsis",
        text: trimmed.replace(/^=+\s*/, ""),
        sceneNumber: currentScene ? currentScene.number : 1,
        page: Math.max(1, Math.ceil(Math.max(1, lineCount) / 55)),
      });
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
      const upperSlug = trimmed.toUpperCase();
      locationsSet.add(upperSlug);
      currentScene = {
        id: `scene-${num}`,
        number: num,
        slugline: upperSlug,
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
        text: upperSlug,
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
    const isDual = trimmed.endsWith("^");
    const cueCore = isDual ? trimmed.slice(0, -1).trim() : trimmed;
    const isAllCaps =
      cueCore === cueCore.toUpperCase() &&
      /[A-Z]/.test(cueCore) &&
      cueCore.length <= 42;

    if (prevEmpty && isAllCaps && nextLine.length > 0) {
      const cleanName = cueCore.replace(/\s*\(.*?\)\s*/g, "").trim();
      charCounts.set(cleanName, (charCounts.get(cleanName) || 0) + 1);
      if (currentScene && !currentScene.characters.includes(cleanName)) {
        currentScene.characters.push(cleanName);
      }
      blocks.push({
        id: `b-${i}`,
        type: "character",
        text: trimmed.toUpperCase(),
        characterName: cleanName,
        isDual,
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
    locations: Array.from(locationsSet),
    stats: {
      totalPages,
      estimatedMinutes: totalPages,
      sceneCount: scenes.length,
      wordCount: rawText.trim() ? rawText.trim().split(/\s+/).length : 0,
      lineCount,
    },
  };
}

function getLocalScripts() {
  try {
    const raw = localStorage.getItem(STORAGE_SCRIPTS_KEY);
    if (!raw) {
      localStorage.setItem(STORAGE_SCRIPTS_KEY, JSON.stringify([]));
      return [];
    }
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

function setLocalScripts(list) {
  localStorage.setItem(STORAGE_SCRIPTS_KEY, JSON.stringify(list));
}

export async function fetchScripts() {
  try {
    const res = await fetch(`${API_BASE}/scripts`);
    if (!res.ok) throw new Error("Backend offline");
    const scripts = await res.json();
    setLocalScripts(scripts);
    return scripts;
  } catch {
    return getLocalScripts().map((s) => ({
      ...s,
      parsed: parseFountainClient(s.content),
    }));
  }
}

export async function fetchScript(id) {
  try {
    const res = await fetch(`${API_BASE}/scripts/${id}`);
    if (!res.ok) throw new Error("Backend offline");
    const data = await res.json();
    setLastActiveScriptId(data.id);
    const local = getLocalScripts().filter((script) => script.id !== data.id);
    setLocalScripts([data, ...local]);
    return data;
  } catch {
    const list = getLocalScripts();
    const found = list.find((s) => s.id === id) || null;
    if (!found) return null;
    setLastActiveScriptId(found.id);
    return { ...found, parsed: parseFountainClient(found.content) };
  }
}

export async function createScript(payload) {
  const newItem = {
    id: `script-${Date.now()}`,
    title: payload.title || "Untitled Screenplay",
    format: payload.format || ".fountain",
    draftLabel: "Draft 1.0",
    category: payload.category || "Feature Films",
    logline: payload.logline || "",
    titlePage: {
      ...DEFAULT_TITLE_PAGE,
      title: payload.title || "Untitled Screenplay",
      draftDate: new Date().toLocaleDateString(),
    },
    updatedAt: "Created just now",
    content: payload.content ?? "",
    beats: [],
  };

  setLastActiveScriptId(newItem.id);

  try {
    const res = await fetch(`${API_BASE}/scripts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newItem),
    });
    if (!res.ok) throw new Error("Backend offline");
    const saved = await res.json();
    setLocalScripts([saved, ...getLocalScripts().filter((script) => script.id !== saved.id)]);
    return saved;
  } catch {
    const list = [newItem, ...getLocalScripts()];
    setLocalScripts(list);
    return { ...newItem, parsed: parseFountainClient(newItem.content) };
  }
}

export async function updateScript(id, payload) {
  try {
    const res = await fetch(`${API_BASE}/scripts/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error("Backend offline");
    const saved = await res.json();
    const local = getLocalScripts();
    const idx = local.findIndex((script) => script.id === id);
    if (idx >= 0) local[idx] = saved;
    else local.unshift(saved);
    setLocalScripts(local);
    return saved;
  } catch {
    const list = getLocalScripts();
    const idx = list.findIndex((s) => s.id === id);
    if (idx !== -1) {
      list[idx] = { ...list[idx], ...payload, updatedAt: "Saved just now" };
      setLocalScripts(list);
      return { ...list[idx], parsed: parseFountainClient(list[idx].content) };
    }
    return null;
  }
}

export async function deleteScript(id) {
  try {
    await fetch(`${API_BASE}/scripts/${id}`, { method: "DELETE" });
  } catch {
    // Fallback to local cleanup
  }
  const filtered = getLocalScripts().filter((s) => s.id !== id);
  setLocalScripts(filtered);
  if (getLastActiveScriptId() === id) {
    localStorage.removeItem(STORAGE_ACTIVE_ID_KEY);
  }
}

export function exportWorkspaceBackup() {
  const payload = {
    exportedAt: new Date().toISOString(),
    settings: getAiConfig(),
    scripts: getLocalScripts(),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `kinofoil-workspace-backup-${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function importWorkspaceBackup(jsonText) {
  const parsed = JSON.parse(jsonText);
  if (Array.isArray(parsed.scripts)) {
    setLocalScripts(parsed.scripts);
  }
  if (parsed.settings && typeof parsed.settings === "object") {
    saveAiConfig(parsed.settings);
  }
}

export async function generateDialogueAltTakes({
  character,
  dialogue,
  sceneContext,
}) {
  const res = await fetch(`${API_BASE}/ai/alt-takes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      character,
      dialogue,
      sceneContext,
    }),
  });
  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(data.error || "Unable to analyze dialogue");
  }
  return data;
}

export async function writeScriptFromPrompt({
  scriptId,
  prompt,
  scope,
  existingContent,
}) {
  const usage = getScriptGenerationUsage(scriptId);
  if (usage.remaining <= 0) {
    throw new Error(
      `Generation limit reached (${usage.limit}/${usage.limit} used for this script).`
    );
  }

  const res = await fetch(`${API_BASE}/ai/write-script`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt,
      scope,
      existingContent,
    }),
  });
  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(data.error || "Unable to generate script content");
  }

  incrementScriptGenerationUsage(scriptId);
  return {
    ...data,
    usage: getScriptGenerationUsage(scriptId),
  };
}

export async function analyzeSceneImage({
  imageBase64,
  mimeType,
  prompt,
  sceneContext,
}) {
  const res = await fetch(`${API_BASE}/ai/analyze-image`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      imageBase64,
      mimeType,
      prompt,
      sceneContext,
    }),
  });
  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(data.error || "Unable to analyze image");
  }
  return data;
}

export async function runSceneLinter(sceneText) {
  const res = await fetch(`${API_BASE}/ai/linter`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sceneText }),
  });
  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(data.error || "Unable to run scene diagnostics");
  }
  return data;
}

export async function sendAiChat(message, sceneContext) {
  const res = await fetch(`${API_BASE}/ai/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, sceneContext }),
  });
  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(data.error || "Unable to reach assistant");
  }
  return data;
}

export async function draftSceneFromBeat(beat) {
  const res = await fetch(`${API_BASE}/ai/draft-beat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ beat }),
  });
  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(data.error || "Unable to draft scene from beat");
  }
  return data;
}

export async function pingAiConnection() {
  const res = await fetch(`${API_BASE}/ai/ping`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  return res.json();
}
