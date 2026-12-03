import React, { useEffect, useState, useMemo, useRef, useLayoutEffect } from "react";
import { useParams, Link } from "react-router-dom";
import StudioShell from "../components/StudioShell";
import {
  fetchScript,
  updateScript,
  parseFountainClient,
  generateDialogueAltTakes,
  writeScriptFromPrompt,
  getScriptGenerationUsage,
  analyzeSceneImage,
  runSceneLinter,
  getAiConfig,
  DEFAULT_TITLE_PAGE,
  getDraftSnapshots,
  saveDraftSnapshot,
  deleteDraftSnapshot,
} from "../api/client";
import "./ScreenplayEditor.css";

const ELEMENT_TYPES = [
  { id: "slugline", label: "Slugline", icon: "movie", placeholder: "INT. LOCATION - NIGHT" },
  { id: "action", label: "Action", icon: "notes", placeholder: "Describe what happens on screen..." },
  { id: "character", label: "Character", icon: "person", placeholder: "CHARACTER NAME" },
  { id: "parenthetical", label: "Parenthetical", icon: "code", placeholder: "(beat)" },
  { id: "dialogue", label: "Dialogue", icon: "chat_bubble_outline", placeholder: "Spoken dialogue..." },
  { id: "transition", label: "Transition", icon: "east", placeholder: "CUT TO:" },
  { id: "note", label: "Note", icon: "sticky_note_2", placeholder: "Non-printing script note..." },
  { id: "synopsis", label: "Synopsis", icon: "subject", placeholder: "Non-printing scene summary..." },
];

const NEXT_TYPE_ON_ENTER = {
  slugline: "action",
  action: "action",
  character: "dialogue",
  parenthetical: "dialogue",
  dialogue: "action",
  transition: "slugline",
  note: "action",
  synopsis: "slugline",
};

const REVISION_COLORS = [
  { id: "none", label: "Revision: Off", dot: "#a1a1aa" },
  { id: "blue", label: "Blue Draft", dot: "#2563eb" },
  { id: "pink", label: "Pink Draft", dot: "#db2777" },
  { id: "yellow", label: "Yellow Draft", dot: "#ca8a04" },
  { id: "green", label: "Green Draft", dot: "#16a34a" },
];

const SLUG_PREFIXES = ["INT. ", "EXT. ", "INT./EXT. ", "EST. "];
const TIME_SUFFIXES = [" - DAY", " - NIGHT", " - CONTINUOUS", " - LATER", " - DAWN"];
const CUE_EXTENSIONS = [" (V.O.)", " (O.S.)", " (CONT'D)", "^"];

function makeBlock(type = "slugline", text = "", revColor = "none") {
  return {
    id: `blk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type,
    text,
    revColor,
  };
}

function blocksToFountain(blocks) {
  return blocks
    .map((b) => {
      const val = b.text || "";
      if (!val.trim()) return "";
      if (b.type === "note") {
        return `\n[[${val.trim()}]]\n`;
      }
      if (b.type === "synopsis") {
        return `\n= ${val.trim()}\n`;
      }
      if (b.type === "slugline" || b.type === "transition") {
        return `\n${val.toUpperCase()}\n`;
      }
      if (b.type === "character") {
        return `\n${val.toUpperCase()}`;
      }
      if (b.type === "parenthetical" || b.type === "dialogue") {
        return val;
      }
      if (
        b.type === "action" &&
        val.trim() === val.trim().toLocaleUpperCase() &&
        /\p{L}/u.test(val) &&
        val.trim().length <= 42
      ) {
        return `\n!${val}\n`;
      }
      return `\n${val}`;
    })
    .filter(Boolean)
    .join("\n")
    .trim();
}

export function downloadFountainFile(title, titlePage, blocks) {
  const headerLines = [];
  if (titlePage?.title) headerLines.push(`Title: ${titlePage.title}`);
  if (titlePage?.credit) headerLines.push(`Credit: ${titlePage.credit}`);
  if (titlePage?.author) headerLines.push(`Author: ${titlePage.author}`);
  if (titlePage?.source) headerLines.push(`Source: ${titlePage.source}`);
  if (titlePage?.draftDate) headerLines.push(`Draft date: ${titlePage.draftDate}`);
  if (titlePage?.contact) headerLines.push(`Contact: ${titlePage.contact}`);

  const headerBlock = headerLines.length ? `${headerLines.join("\n")}\n\n` : "";
  const body = blocksToFountain(blocks);
  const blob = new Blob([`${headerBlock}${body}\n`], {
    type: "text/plain;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.fountain`;
  a.click();
  URL.revokeObjectURL(url);
}

/* Group consecutive blocks into Dual Dialogue columns when ^ is used */
function buildRenderRows(blocks) {
  const rows = [];
  let i = 0;

  while (i < blocks.length) {
    const current = blocks[i];

    if (current.type === "character") {
      const leftGroup = [current];
      let j = i + 1;
      while (
        j < blocks.length &&
        (blocks[j].type === "parenthetical" || blocks[j].type === "dialogue")
      ) {
        leftGroup.push(blocks[j]);
        j++;
      }

      if (
        j < blocks.length &&
        blocks[j].type === "character" &&
        blocks[j].text.trim().endsWith("^")
      ) {
        const rightGroup = [blocks[j]];
        let k = j + 1;
        while (
          k < blocks.length &&
          (blocks[k].type === "parenthetical" || blocks[k].type === "dialogue")
        ) {
          rightGroup.push(blocks[k]);
          k++;
        }
        rows.push({
          kind: "dual",
          id: `dual-${current.id}-${blocks[j].id}`,
          left: leftGroup,
          right: rightGroup,
        });
        i = k;
        continue;
      }
    }

    rows.push({ kind: "single", id: current.id, block: current });
    i++;
  }

  return rows;
}

function AutoGrowBlock({
  block,
  isFocused,
  isSelectedAi,
  isTableReadHighlighted,
  spellcheckEnabled,
  registerRef,
  onFocus,
  onChangeText,
  onKeyDown,
  suggestions,
  activeSuggestionIdx,
  onSelectSuggestion,
}) {
  const localRef = useRef(null);

  useLayoutEffect(() => {
    const el = localRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [block.text, block.type]);

  const meta =
    ELEMENT_TYPES.find((e) => e.id === block.type) || ELEMENT_TYPES[1];

  const revClass =
    block.revColor && block.revColor !== "none"
      ? `rev-${block.revColor}`
      : "";

  return (
    <div
      className={`kf-live-block-wrap ${isFocused ? "focused" : ""} ${
        isSelectedAi ? "selected-ai" : ""
      } ${isTableReadHighlighted ? "table-read-active" : ""} ${revClass} ${
        block.type === "note" || block.type === "synopsis"
          ? "no-print-block"
          : ""
      }`}
    >
      <textarea
        ref={(node) => {
          localRef.current = node;
          if (registerRef) registerRef(node);
        }}
        rows={1}
        value={block.text}
        placeholder={isFocused ? meta.placeholder : ""}
        onFocus={onFocus}
        onChange={(e) => onChangeText(e.target.value)}
        onKeyDown={onKeyDown}
        spellCheck={
          spellcheckEnabled &&
          (block.type === "action" ||
            block.type === "dialogue" ||
            block.type === "note" ||
            block.type === "synopsis")
        }
        className={`kf-live-input kf-live-${block.type}`}
      />

      {block.revColor && block.revColor !== "none" && (
        <span className="kf-rev-star" aria-hidden="true">
          *
        </span>
      )}

      {isFocused && suggestions && suggestions.length > 0 && (
        <div className="kf-autocomplete-menu no-print-block">
          {suggestions.map((item, idx) => (
            <button
              key={item}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onSelectSuggestion(item);
              }}
              className={`kf-autocomplete-item ${
                idx === activeSuggestionIdx ? "active" : ""
              }`}
            >
              {item}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ScreenplayEditor() {
  const { id } = useParams();
  const studioConfig = getAiConfig();

  const [script, setScript] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [blocks, setBlocks] = useState([makeBlock("slugline", "")]);
  const [focusedId, setFocusedId] = useState(null);
  const [activeSceneNum, setActiveSceneNum] = useState(1);
  const [saveState, setSaveState] = useState("Saved");

  // Title Page state
  const [titlePage, setTitlePage] = useState(DEFAULT_TITLE_PAGE);
  const [showTitlePageModal, setShowTitlePageModal] = useState(false);

  // Autocomplete selection index
  const [suggestionIdx, setSuggestionIdx] = useState(0);

  // Revision Mode & Draft Snapshots
  const [revisionColor, setRevisionColor] = useState("none");
  const [showSnapshotsModal, setShowSnapshotsModal] = useState(false);
  const [snapshots, setSnapshots] = useState([]);
  const [snapshotLabel, setSnapshotLabel] = useState("");

  // Drag-and-Drop Scene Reordering
  const [draggedSceneNum, setDraggedSceneNum] = useState(null);
  const [dragOverSceneNum, setDragOverSceneNum] = useState(null);

  // Find, Replace & Global Character Rename
  const [showFindBar, setShowFindBar] = useState(false);
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [renameFrom, setRenameFrom] = useState("");
  const [renameTo, setRenameTo] = useState("");

  // Table Read Character Highlight
  const [tableReadChar, setTableReadChar] = useState("");

  // AI Assistant Sidebar (hidden by default)
  const [aiSidebarOpen, setAiSidebarOpen] = useState(false);

  const blockRefs = useRef({});
  const pendingFocusId = useRef(null);
  const imageInputRef = useRef(null);
  const saveTimerRef = useRef(null);
  const pendingSaveRef = useRef(null);
  const saveVersionRef = useRef(0);

  const [inspectorTab, setInspectorTab] = useState("dialogue");
  const [selectedDialogueId, setSelectedDialogueId] = useState(null);
  const [contextNote, setContextNote] = useState("");
  const [altTakes, setAltTakes] = useState([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");

  // Prompt-to-Script Writer state
  const [writeScope, setWriteScope] = useState("scene");
  const [writePrompt, setWritePrompt] = useState("");
  const [genUsage, setGenUsage] = useState(() => getScriptGenerationUsage(id));

  // Vision state
  const [imageData, setImageData] = useState(null);
  const [imagePrompt, setImagePrompt] = useState(
    "Analyze lighting, framing, and mood, then write a screenplay Action paragraph translating this image onto the page."
  );
  const [imageAnalysis, setImageAnalysis] = useState(null);

  const [linterNotes, setLinterNotes] = useState([]);

  useEffect(() => {
    setGenUsage(getScriptGenerationUsage(id));
    setSnapshots(getDraftSnapshots(id));
  }, [id]);

  useEffect(() => () => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    const pending = pendingSaveRef.current;
    if (pending?.id === id) {
      updateScript(id, { content: pending.content, blocks: pending.blocks });
    }
  }, [id]);

  // Global Ctrl+F shortcut for Find & Replace
  useEffect(() => {
    const onGlobalKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setShowFindBar(true);
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, []);

  useEffect(() => {
    let mounted = true;
    fetchScript(id).then((data) => {
      if (!mounted) return;
      if (!data) {
        setNotFound(true);
        return;
      }
      setNotFound(false);
      setScript(data);
      setTitlePage({
        ...DEFAULT_TITLE_PAGE,
        title: data.title || "",
        ...(data.titlePage || {}),
      });

      const parsedInit = parseFountainClient(data.content || "");
      if ((Array.isArray(data.blocks) && data.blocks.length > 0) || parsedInit.blocks.length > 0) {
        const mapped = Array.isArray(data.blocks) && data.blocks.length > 0
          ? data.blocks
          : parsedInit.blocks.map((b) => ({ id: b.id, type: b.type, text: b.text, revColor: "none" }));
        setBlocks(mapped);
        setFocusedId(mapped[0].id);
      } else {
        const firstEmpty = makeBlock("slugline", "");
        setBlocks([firstEmpty]);
        setFocusedId(firstEmpty.id);
        pendingFocusId.current = firstEmpty.id;
      }
    });
    return () => {
      mounted = false;
    };
  }, [id]);

  useEffect(() => {
    if (pendingFocusId.current) {
      const target = blockRefs.current[pendingFocusId.current];
      if (target && typeof target.focus === "function") {
        target.focus();
        const len = target.value.length;
        target.setSelectionRange(len, len);
        pendingFocusId.current = null;
      }
    }
  }, [blocks]);

  const rawText = useMemo(() => blocksToFountain(blocks), [blocks]);
  const parsed = useMemo(() => parseFountainClient(rawText), [rawText]);

  const blockSceneMap = useMemo(() => {
    let currentScene = 0;
    return blocks.map((b) => {
      if (b.type === "slugline") currentScene++;
      return currentScene || 1;
    });
  }, [blocks]);

  const persistBlocks = (nextBlocks) => {
    setBlocks(nextBlocks);
    setSaveState("Saving...");
    const draft = { id, content: blocksToFountain(nextBlocks), blocks: nextBlocks };
    pendingSaveRef.current = draft;
    const version = ++saveVersionRef.current;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      try {
        await updateScript(id, { content: draft.content, blocks: draft.blocks });
        if (version === saveVersionRef.current) {
          pendingSaveRef.current = null;
          setSaveState("Saved");
        }
      } catch {
        if (version === saveVersionRef.current) setSaveState("Save failed");
      }
    }, studioConfig.autosaveDelayMs || 300);
  };

  const handleSaveTitlePage = (e) => {
    e.preventDefault();
    const updatedTitle = titlePage.title.trim() || script?.title || "Untitled";
    const nextTitlePage = { ...titlePage, title: updatedTitle };
    setTitlePage(nextTitlePage);
    setScript((prev) =>
      prev ? { ...prev, title: updatedTitle, titlePage: nextTitlePage } : prev
    );
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    pendingSaveRef.current = null;
    saveVersionRef.current++;
    updateScript(id, { title: updatedTitle, titlePage: nextTitlePage, content: rawText, blocks });
    setShowTitlePageModal(false);
  };

  const handleRevisionColorChange = (color) => {
    setRevisionColor(color);
    if (!focusedBlock) return;
    const next = blocks.map((block) => block.id === focusedBlock.id
      ? { ...block, revColor: color }
      : block);
    persistBlocks(next);
  };

  const handleSaveProject = async () => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    pendingSaveRef.current = null;
    saveVersionRef.current++;
    setSaveState("Saving...");
    try {
      const saved = await updateScript(id, { title: script?.title, titlePage, content: rawText, blocks });
      if (!saved) throw new Error("Project could not be saved.");
      setSaveState("Saved");
    } catch {
      setSaveState("Save failed");
    }
  };

  const focusedBlock = useMemo(
    () => blocks.find((b) => b.id === focusedId) || blocks[0],
    [blocks, focusedId]
  );

  const activeSuggestions = useMemo(() => {
    if (!focusedBlock) return [];
    const val = focusedBlock.text || "";
    const upper = val.toUpperCase();

    if (focusedBlock.type === "character") {
      const castNames = parsed.characters.map((c) => c.name);
      if (!val.trim()) {
        return castNames.slice(0, 6);
      }
      const exactChar = castNames.find((c) => c === upper.trim());
      if (exactChar) {
        return CUE_EXTENSIONS.map((ext) => `${exactChar}${ext}`);
      }
      return castNames
        .filter((c) => c.startsWith(upper.trim()) && c !== upper.trim())
        .slice(0, 6);
    }

    if (focusedBlock.type === "slugline") {
      if (!val.trim()) {
        return SLUG_PREFIXES;
      }
      const matchesPrefix = SLUG_PREFIXES.filter(
        (p) => p.startsWith(upper) && p !== upper
      );
      if (matchesPrefix.length > 0) return matchesPrefix;

      const matchingLocations = (parsed.locations || [])
        .filter((loc) => loc.startsWith(upper) && loc !== upper)
        .slice(0, 5);
      if (matchingLocations.length > 0) return matchingLocations;

      if (
        /^(INT\.|EXT\.|INT\.\/EXT\.|EST\.)\s+\S+/.test(upper) &&
        !upper.includes(" - ")
      ) {
        return TIME_SUFFIXES.map((suf) => `${upper.trimEnd()}${suf}`);
      }
    }

    return [];
  }, [focusedBlock, parsed.characters, parsed.locations]);

  useEffect(() => {
    setSuggestionIdx(0);
  }, [focusedId, focusedBlock?.text, focusedBlock?.type]);

  const applySuggestion = (suggestionText) => {
    if (!focusedBlock) return;
    const next = blocks.map((b) =>
      b.id === focusedBlock.id
        ? {
            ...b,
            text: suggestionText,
            revColor: revisionColor !== "none" ? revisionColor : b.revColor,
          }
        : b
    );
    persistBlocks(next);
    pendingFocusId.current = focusedBlock.id;
  };

  const selectedDialogueBlock = useMemo(() => {
    if (!selectedDialogueId) return null;
    const idx = blocks.findIndex((b) => b.id === selectedDialogueId);
    if (idx === -1) return null;
    let speaker = "CHARACTER";
    for (let i = idx - 1; i >= 0; i--) {
      if (blocks[i].type === "character" && blocks[i].text.trim()) {
        speaker = blocks[i].text.replace(/\^$/, "").trim().toUpperCase();
        break;
      }
    }
    return { ...blocks[idx], speaker };
  }, [blocks, selectedDialogueId]);

  const activeScene = useMemo(() => {
    return (
      parsed.scenes.find((s) => s.number === activeSceneNum) ||
      parsed.scenes[0] || {
        number: 1,
        slugline: "UNTITLED SCENE",
        rawLines: [],
      }
    );
  }, [parsed.scenes, activeSceneNum]);

  const activeSceneContext = useMemo(() => {
    return rawText.trim() || "Empty scene.";
  }, [rawText]);

  const handleBlockTextChange = (blockId, newValue) => {
    const autoCap = getAiConfig().autoCapitalize !== false;
    const next = blocks.map((b) => {
      if (b.id !== blockId) return b;
      let nextType = b.type;
      let cleanText = newValue;

      if (
        nextType === "action" &&
        /^(INT\.|EXT\.|EST\.|INT\.\/EXT\.|I\/E\.)\s/i.test(newValue)
      ) {
        nextType = "slugline";
      } else if (nextType === "action" && newValue.startsWith("(")) {
        nextType = "parenthetical";
      } else if (
        nextType === "action" &&
        /^(CUT TO:|FADE IN:|FADE OUT\.)$/i.test(newValue.trim())
      ) {
        nextType = "transition";
      } else if (
        nextType === "action" &&
        newValue.startsWith("[[") &&
        newValue.endsWith("]]")
      ) {
        nextType = "note";
        cleanText = newValue.slice(2, -2);
      } else if (nextType === "action" && newValue.startsWith("= ")) {
        nextType = "synopsis";
        cleanText = newValue.slice(2);
      }

      const shouldUpper =
        autoCap &&
        (nextType === "slugline" ||
          nextType === "character" ||
          nextType === "transition");

      return {
        ...b,
        type: nextType,
        text: shouldUpper ? cleanText.toUpperCase() : cleanText,
        revColor: revisionColor !== "none" ? revisionColor : b.revColor,
      };
    });

    persistBlocks(next);
  };

  const changeFocusedBlockType = (newType) => {
    if (!focusedBlock) return;
    const autoCap = getAiConfig().autoCapitalize !== false;
    const next = blocks.map((b) => {
      if (b.id !== focusedBlock.id) return b;
      const shouldUpper =
        autoCap &&
        (newType === "slugline" ||
          newType === "character" ||
          newType === "transition");
      return {
        ...b,
        type: newType,
        text: shouldUpper ? b.text.toUpperCase() : b.text,
      };
    });
    persistBlocks(next);
    pendingFocusId.current = focusedBlock.id;
  };

  const handleBlockKeyDown = (e, idx, block) => {
    if (activeSuggestions.length > 0 && block.id === focusedId) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSuggestionIdx((prev) => (prev + 1) % activeSuggestions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSuggestionIdx(
          (prev) => (prev - 1 + activeSuggestions.length) % activeSuggestions.length
        );
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        applySuggestion(activeSuggestions[suggestionIdx] || activeSuggestions[0]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setSuggestionIdx(-1);
        return;
      }
    }

    if (e.key === "Tab") {
      e.preventDefault();
      const cycleTypes = [
        "slugline",
        "action",
        "character",
        "parenthetical",
        "dialogue",
        "transition",
      ];
      const curIdx = cycleTypes.indexOf(block.type);
      const nextIdx = curIdx === -1 ? 1 : (curIdx + 1) % cycleTypes.length;
      changeFocusedBlockType(cycleTypes[nextIdx]);
      return;
    }

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      const nextType = NEXT_TYPE_ON_ENTER[block.type] || "action";
      const created = makeBlock(nextType, "", revisionColor);
      const copy = [...blocks];
      copy.splice(idx + 1, 0, created);
      pendingFocusId.current = created.id;
      setFocusedId(created.id);
      persistBlocks(copy);
      return;
    }

    if (e.key === "Backspace" && block.text === "" && blocks.length > 1) {
      e.preventDefault();
      const prevBlock = blocks[Math.max(0, idx - 1)];
      const copy = blocks.filter((b) => b.id !== block.id);
      pendingFocusId.current = prevBlock.id;
      setFocusedId(prevBlock.id);
      persistBlocks(copy);
      return;
    }

    if (e.key === "ArrowUp" && idx > 0 && e.target.selectionStart === 0) {
      e.preventDefault();
      const prev = blocks[idx - 1];
      setFocusedId(prev.id);
      pendingFocusId.current = prev.id;
    } else if (
      e.key === "ArrowDown" &&
      idx < blocks.length - 1 &&
      e.target.selectionStart === block.text.length
    ) {
      e.preventDefault();
      const next = blocks[idx + 1];
      setFocusedId(next.id);
      pendingFocusId.current = next.id;
    }
  };

  const handleSceneDrop = (targetSceneNum) => {
    if (!draggedSceneNum || draggedSceneNum === targetSceneNum) {
      setDraggedSceneNum(null);
      setDragOverSceneNum(null);
      return;
    }

    const grouped = new Map();
    blocks.forEach((b, i) => {
      const sNum = blockSceneMap[i] || 1;
      if (!grouped.has(sNum)) grouped.set(sNum, []);
      grouped.get(sNum).push(b);
    });

    const orderedNums = Array.from(grouped.keys());
    const fromIdx = orderedNums.indexOf(draggedSceneNum);
    const toIdx = orderedNums.indexOf(targetSceneNum);
    if (fromIdx === -1 || toIdx === -1) return;

    const [moved] = orderedNums.splice(fromIdx, 1);
    orderedNums.splice(toIdx, 0, moved);

    const reorderedBlocks = orderedNums.flatMap((num) => grouped.get(num));
    persistBlocks(reorderedBlocks);
    setActiveSceneNum(toIdx + 1);
    setDraggedSceneNum(null);
    setDragOverSceneNum(null);
  };

  const findMatchCount = useMemo(() => {
    if (!findText.trim()) return 0;
    const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const matches = rawText.match(new RegExp(escaped, "gi"));
    return matches ? matches.length : 0;
  }, [findText, rawText]);

  const handleReplaceAll = () => {
    if (!findText.trim()) return;
    const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(escaped, "gi");
    const next = blocks.map((b) => {
      if (!regex.test(b.text)) return b;
      const replaced = b.text.replace(regex, replaceText);
      return {
        ...b,
        text:
          b.type === "slugline" || b.type === "character" || b.type === "transition"
            ? replaced.toUpperCase()
            : replaced,
        revColor: revisionColor !== "none" ? revisionColor : b.revColor,
      };
    });
    persistBlocks(next);
  };

  const handleGlobalCharacterRename = (e) => {
    e.preventDefault();
    const fromClean = renameFrom.trim().toUpperCase();
    const toClean = renameTo.trim().toUpperCase();
    if (!fromClean || !toClean || fromClean === toClean) return;

    const escaped = fromClean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const wordRegex = new RegExp(`\\b${escaped}\\b`, "gi");
    const toTitleCase =
      toClean.charAt(0).toUpperCase() + toClean.slice(1).toLowerCase();

    const next = blocks.map((b) => {
      if (b.type === "character") {
        const updated = b.text.replace(wordRegex, toClean);
        return updated !== b.text ? { ...b, text: updated } : b;
      }
      if (b.type === "action" || b.type === "dialogue") {
        const updated = b.text.replace(wordRegex, (match) =>
          match === match.toUpperCase() ? toClean : toTitleCase
        );
        return updated !== b.text ? { ...b, text: updated } : b;
      }
      return b;
    });

    persistBlocks(next);
    setRenameFrom("");
    setRenameTo("");
  };

  const handleCreateSnapshot = (e) => {
    e.preventDefault();
    const updated = saveDraftSnapshot(id, snapshotLabel, rawText, parsed.stats);
    setSnapshots(updated);
    setSnapshotLabel("");
  };

  const handleRestoreSnapshot = (snap) => {
    if (!window.confirm(`Restore "${snap.label}" onto the active sheet?`)) return;
    const parsedSnap = parseFountainClient(snap.content || "");
    const mapped =
      parsedSnap.blocks.length > 0
        ? parsedSnap.blocks.map((b) => ({
            id: b.id,
            type: b.type,
            text: b.text,
            revColor: "none",
          }))
        : [makeBlock("slugline", "")];
    persistBlocks(mapped);
    setShowSnapshotsModal(false);
  };

  const handleAnalyzeDialogueContext = async () => {
    if (!selectedDialogueBlock || !selectedDialogueBlock.text.trim()) return;
    setAiLoading(true);
    setAiError("");
    setAltTakes([]);
    setContextNote("");
    try {
      const res = await generateDialogueAltTakes({
        character: selectedDialogueBlock.speaker,
        dialogue: selectedDialogueBlock.text,
        sceneContext: activeSceneContext,
      });
      setContextNote(res.contextNote || "");
      setAltTakes(Array.isArray(res.takes) ? res.takes : []);
    } catch (err) {
      setAiError(err.message);
    } finally {
      setAiLoading(false);
    }
  };

  const applyAltTake = (newLine) => {
    if (!selectedDialogueBlock) return;
    const next = blocks.map((b) =>
      b.id === selectedDialogueBlock.id
        ? {
            ...b,
            text: newLine,
            revColor: revisionColor !== "none" ? revisionColor : b.revColor,
          }
        : b
    );
    persistBlocks(next);
  };

  const handleWriteFromPrompt = async (e) => {
    e.preventDefault();
    if (!writePrompt.trim()) return;
    setAiLoading(true);
    setAiError("");
    try {
      const res = await writeScriptFromPrompt({
        scriptId: id,
        prompt: writePrompt,
        scope: writeScope,
        existingContent: rawText,
      });
      setGenUsage(res.usage);

      const combined = rawText
        ? `${rawText}\n\n${res.fountainText}`
        : res.fountainText;
      const parsedNext = parseFountainClient(combined);
      const mapped = parsedNext.blocks.map((b) => ({
        id: b.id,
        type: b.type,
        text: b.text,
        revColor: revisionColor,
      }));
      if (mapped.length > 0) {
        persistBlocks(mapped);
        setFocusedId(mapped[mapped.length - 1].id);
      }
      setWritePrompt("");
    } catch (err) {
      setAiError(err.message);
    } finally {
      setAiLoading(false);
    }
  };

  const handleImageSelected = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      const dataUrl = String(evt.target?.result || "");
      const [header, base64] = dataUrl.split(",");
      const mimeMatch = header.match(/data:(.*?);base64/);
      setImageData({
        previewUrl: dataUrl,
        base64,
        mimeType: mimeMatch ? mimeMatch[1] : file.type || "image/jpeg",
        name: file.name,
      });
      setImageAnalysis(null);
      setAiError("");
    };
    reader.readAsDataURL(file);
  };

  const handleAnalyzeImage = async () => {
    if (!imageData?.base64) return;
    setAiLoading(true);
    setAiError("");
    try {
      const res = await analyzeSceneImage({
        imageBase64: imageData.base64,
        mimeType: imageData.mimeType,
        prompt: imagePrompt,
        sceneContext: activeSceneContext,
      });
      setImageAnalysis(res);
    } catch (err) {
      setAiError(err.message);
    } finally {
      setAiLoading(false);
    }
  };

  const insertActionParagraph = (actionText) => {
    if (!actionText?.trim()) return;
    const newAction = makeBlock("action", actionText.trim(), revisionColor);
    const next = [...blocks, newAction];
    pendingFocusId.current = newAction.id;
    setFocusedId(newAction.id);
    persistBlocks(next);
  };

  const handleRunLinter = async () => {
    setAiLoading(true);
    setAiError("");
    try {
      const res = await runSceneLinter(activeSceneContext);
      setLinterNotes(Array.isArray(res.issues) ? res.issues : []);
    } catch (err) {
      setAiError(err.message);
    } finally {
      setAiLoading(false);
    }
  };

  const renderRows = useMemo(() => buildRenderRows(blocks), [blocks]);

  const renderPages = useMemo(() => {
    const pages = [[]];
    let usedLines = 0;
    renderRows.forEach((row) => {
      const rowBlocks = row.kind === "dual" ? [...row.left, ...row.right] : [row.block];
      const lines = rowBlocks.reduce((sum, block) => {
        const width = block.type === "dialogue" ? 38 : block.type === "parenthetical" ? 34 : 62;
        const textLines = Math.max(1, Math.ceil((block.text || "").length / width));
        return sum + textLines + (block.type === "slugline" ? 2 : 1);
      }, row.kind === "dual" ? 1 : 0);
      if (usedLines && usedLines + lines > 54) {
        pages.push([]);
        usedLines = 0;
      }
      pages[pages.length - 1].push(row);
      usedLines += lines;
    });
    return pages;
  }, [renderRows]);

  const blockSpeakerMap = useMemo(() => {
    let lastSpeaker = "";
    return blocks.map((b) => {
      if (b.type === "character") {
        lastSpeaker = b.text
          .replace(/\s*\(.*?\)\s*/g, "")
          .replace(/\^$/, "")
          .trim()
          .toUpperCase();
        return lastSpeaker;
      }
      if (b.type === "parenthetical" || b.type === "dialogue") {
        return lastSpeaker;
      }
      lastSpeaker = "";
      return "";
    });
  }, [blocks]);

  const blockIndexById = useMemo(() => {
    const map = new Map();
    blocks.forEach((b, i) => map.set(b.id, i));
    return map;
  }, [blocks]);

  const activeRevMeta =
    REVISION_COLORS.find((r) => r.id === revisionColor) || REVISION_COLORS[0];

  if (notFound) {
    return (
      <StudioShell>
        <div style={{ padding: "40px" }} className="kf-page-enter">
          <div
            style={{
              background: "var(--bg-elevated)",
              border: "1px solid var(--border-hairline)",
              borderRadius: "var(--radius-lg)",
              padding: "28px",
              maxWidth: "520px",
            }}
          >
            <h2 style={{ margin: "0 0 8px" }}>No Screenplay Selected</h2>
            <p style={{ color: "var(--ink-secondary)", marginBottom: "18px" }}>
              Create a screenplay sheet in Project Scripts to begin writing.
            </p>
            <Link to="/library" className="kf-btn-amber kf-btn-transition">
              Go to Project Scripts
            </Link>
          </div>
        </div>
      </StudioShell>
    );
  }

  return (
    <StudioShell scriptId={id}>
      {/* Dedicated Print-Only Hollywood Title Page */}
      <section className="kf-print-title-page" aria-hidden="true">
        <div className="kf-print-title-center">
          <div className="kf-print-title-main">
            {(titlePage.title || script?.title || "UNTITLED").toUpperCase()}
          </div>
          {titlePage.credit && (
            <div className="kf-print-title-line">{titlePage.credit}</div>
          )}
          {titlePage.author && (
            <div className="kf-print-title-line">{titlePage.author}</div>
          )}
          {titlePage.source && (
            <div className="kf-print-title-source">{titlePage.source}</div>
          )}
        </div>
        <div className="kf-print-title-footer">
          <div>{titlePage.draftDate}</div>
          <div style={{ whiteSpace: "pre-line" }}>{titlePage.contact}</div>
        </div>
      </section>

      <div
        className={`kf-editor-layout ${
          aiSidebarOpen ? "" : "ai-hidden"
        } kf-page-enter`}
      >
        {/* Left Pane: Drag-and-Drop Scene Navigator */}
        <aside className="kf-outline-pane">
          <div>
            <div className="kf-outline-header">
              <div className="kf-outline-script-title">
                {titlePage.title || script?.title || "Untitled"}
              </div>
              <div className="kf-outline-subrow">
                <h2 className="kf-pane-heading" style={{ margin: 0 }}>
                  Scenes ({parsed.scenes.length})
                </h2>
                {parsed.scenes.length > 1 && (
                  <span style={{ fontSize: "10.5px", color: "var(--ink-muted)" }}>
                    Drag to reorder
                  </span>
                )}
              </div>
            </div>

            {parsed.scenes.length === 0 ? (
              <p
                style={{
                  fontSize: "12px",
                  color: "var(--ink-muted)",
                  padding: "0 6px",
                  lineHeight: 1.5,
                }}
              >
                Type a slugline like <code>INT. CAFE - DAY</code> on the sheet.
              </p>
            ) : (
              <div className="kf-scene-list">
                {parsed.scenes.map((scene, sceneIndex) => (
                  <React.Fragment key={scene.id}>
                    {(sceneIndex === 0 || parsed.scenes[sceneIndex - 1].act !== scene.act) && (
                      <div className="kf-act-divider">{scene.act}</div>
                    )}
                    <button
                      type="button"
                      draggable
                      onDragStart={() => setDraggedSceneNum(scene.number)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOverSceneNum(scene.number);
                      }}
                      onDragLeave={() => setDragOverSceneNum(null)}
                      onDrop={() => handleSceneDrop(scene.number)}
                      onClick={() => setActiveSceneNum(scene.number)}
                      className={`kf-scene-item ${
                        scene.number === activeScene.number ? "active" : ""
                      } ${dragOverSceneNum === scene.number ? "drag-over" : ""}`}
                    >
                      <div className="kf-scene-item-top">
                        <span>⋮⋮ SCENE {String(scene.number).padStart(2, "0")}</span>
                        <span>P.{scene.page}</span>
                      </div>
                      <div className="kf-scene-item-slug">{scene.slugline}</div>
                    </button>
                  </React.Fragment>
                ))}
              </div>
            )}
          </div>

          <div className="kf-stats-box">
            <div className="kf-stat-row">
              <span>STATUS</span>
              <strong style={{ color: "var(--success)" }}>{saveState}</strong>
            </div>
            <div className="kf-stat-row">
              <span>PAGES / MIN</span>
              <strong>
                {renderPages.length}p (~{renderPages.length}m)
              </strong>
            </div>
            <div className="kf-stat-row">
              <span>WORDS</span>
              <strong>{parsed.stats.wordCount}</strong>
            </div>
          </div>
        </aside>

        {/* Center Pane: Modern Full-Width Studio Deck + Manuscript Sheet */}
        <section className="kf-editor-center">
          <div className="kf-studio-deck">
            {/* Row 1: Scene Context Badge + Document & File Actions */}
            <div className="kf-deck-primary">
              <div className="kf-deck-context">
                <span className="kf-scene-badge">
                  {parsed.scenes.length > 0
                    ? `SCENE ${String(activeScene.number).padStart(2, "0")}`
                    : "DRAFT"}
                </span>
                <span className="kf-deck-slugline">
                  {parsed.scenes.length > 0
                    ? activeScene.slugline
                    : (titlePage.title || script?.title || "UNTITLED").toUpperCase()}
                </span>
              </div>

              <div className="kf-deck-actions">
                <button
                  type="button"
                  onClick={() => setShowTitlePageModal(true)}
                  className="kf-action-btn"
                >
                  <span className="material-symbols-outlined">article</span>
                  <span>Project Name &amp; Title Page</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowSnapshotsModal(true)}
                  className="kf-action-btn"
                >
                  <span className="material-symbols-outlined">history</span>
                  <span>Snapshots</span>
                  <span className="kf-count-pill">{snapshots.length}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowFindBar((prev) => !prev)}
                  className={`kf-action-btn ${showFindBar ? "active" : ""}`}
                >
                  <span className="material-symbols-outlined">search</span>
                  <span>Find</span>
                </button>

                <div className="kf-deck-divider" />

                <button type="button" onClick={handleSaveProject} className="kf-action-btn primary-save">
                  <span className="material-symbols-outlined">save</span>
                  <span>Save Project</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    downloadFountainFile(
                      titlePage.title || script?.title || "screenplay",
                      titlePage,
                      blocks
                    )
                  }
                  className="kf-action-btn primary-save"
                >
                  <span className="material-symbols-outlined">download</span>
                  <span>Export .fountain</span>
                </button>

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="kf-action-btn"
                >
                  <span className="material-symbols-outlined">picture_as_pdf</span>
                  <span>Export PDF</span>
                </button>

                <button
                  type="button"
                  onClick={() => setAiSidebarOpen((prev) => !prev)}
                  className={`kf-action-btn ai-trigger ${
                    aiSidebarOpen ? "active" : ""
                  }`}
                >
                  <span className="material-symbols-outlined">auto_awesome</span>
                  <span>{aiSidebarOpen ? "Hide AI" : "AI Assistant"}</span>
                </button>
              </div>
            </div>

            {/* Row 2: Segmented Screenplay Elements + Revision & Table Read Modes */}
            <div className="kf-deck-secondary">
              <div className="kf-element-segmented">
                {ELEMENT_TYPES.map((el) => (
                  <button
                    key={el.id}
                    type="button"
                    onClick={() => changeFocusedBlockType(el.id)}
                    className={`kf-seg-btn ${
                      focusedBlock?.type === el.id ? "active" : ""
                    }`}
                  >
                    <span className="material-symbols-outlined">{el.icon}</span>
                    <span>{el.label}</span>
                  </button>
                ))}
              </div>

              <div className="kf-deck-modes">
                <label className="kf-mode-pill">
                  <span
                    className="kf-rev-dot"
                    style={{ backgroundColor: activeRevMeta.dot }}
                  />
                  <select
                    aria-label="Revision Color"
                    value={revisionColor}
                    onChange={(e) => handleRevisionColorChange(e.target.value)}
                    className="kf-mode-select"
                  >
                    {REVISION_COLORS.map((rc) => (
                      <option key={rc.id} value={rc.id}>
                        {rc.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="kf-mode-pill">
                  <span className="material-symbols-outlined">
                    record_voice_over
                  </span>
                  <select
                    aria-label="Table Read Highlight"
                    value={tableReadChar}
                    onChange={(e) => setTableReadChar(e.target.value)}
                    className="kf-mode-select"
                  >
                    <option value="">Table Read: Off</option>
                    {parsed.characters.map((c) => (
                      <option key={c.name} value={c.name}>
                        Read: {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          </div>

          {/* Find, Replace & Global Character Rename Bar */}
          {showFindBar && (
            <div className="kf-find-bar kf-popover-enter">
              <div className="kf-find-row">
                <input
                  type="text"
                  className="kf-input"
                  placeholder="Find text..."
                  value={findText}
                  onChange={(e) => setFindText(e.target.value)}
                />
                <input
                  type="text"
                  className="kf-input"
                  placeholder="Replace with..."
                  value={replaceText}
                  onChange={(e) => setReplaceText(e.target.value)}
                />
                <span className="kf-match-badge">
                  {findMatchCount} matches
                </span>
                <button
                  type="button"
                  onClick={handleReplaceAll}
                  className="kf-action-btn primary-save"
                >
                  Replace All
                </button>
                <button
                  type="button"
                  onClick={() => setShowFindBar(false)}
                  className="kf-delete-icon-btn"
                >
                  <span className="material-symbols-outlined" style={{ fontSize: 18 }}>
                    close
                  </span>
                </button>
              </div>

              <form onSubmit={handleGlobalCharacterRename} className="kf-find-row">
                <input
                  type="text"
                  className="kf-input"
                  placeholder="Character name to rename (e.g. ELENA)..."
                  value={renameFrom}
                  onChange={(e) => setRenameFrom(e.target.value)}
                />
                <input
                  type="text"
                  className="kf-input"
                  placeholder="New character name (e.g. CLARA)..."
                  value={renameTo}
                  onChange={(e) => setRenameTo(e.target.value)}
                />
                <button type="submit" className="kf-action-btn">
                  <span className="material-symbols-outlined">badge</span>
                  <span>Rename Cast</span>
                </button>
              </form>
            </div>
          )}

          {/* Archival 8.5" US Letter Manuscript Sheet */}
          <div className="kf-manuscript-pages">
            {renderPages.map((pageRows, pageIndex) => (
            <div className="kf-manuscript-sheet" key={`page-${pageIndex}`}>
              <div className="kf-sheet-meta">
                <span>{(titlePage.title || script?.title || "UNTITLED").toUpperCase()}</span>
                <span>PAGE {pageIndex + 1} OF {renderPages.length}</span>
              </div>

            {pageRows.map((row) => {
              if (row.kind === "dual") {
                return (
                  <div key={row.id} className="kf-dual-dialogue-grid">
                    <div className="kf-dual-col">
                      {row.left.map((blk) => {
                        const idx = blockIndexById.get(blk.id) ?? 0;
                        return (
                          <AutoGrowBlock
                            key={blk.id}
                            block={blk}
                            spellcheckEnabled={studioConfig.spellcheck !== false}
                            registerRef={(node) => {
                              if (node) blockRefs.current[blk.id] = node;
                              else delete blockRefs.current[blk.id];
                            }}
                            isFocused={focusedId === blk.id}
                            isSelectedAi={selectedDialogueId === blk.id}
                            isTableReadHighlighted={
                              Boolean(tableReadChar) &&
                              blockSpeakerMap[idx] === tableReadChar
                            }
                            onFocus={() => {
                              setFocusedId(blk.id);
                              if (blk.type === "dialogue") {
                                setSelectedDialogueId(blk.id);
                              }
                            }}
                            onChangeText={(val) =>
                              handleBlockTextChange(blk.id, val)
                            }
                            onKeyDown={(e) => handleBlockKeyDown(e, idx, blk)}
                            suggestions={
                              focusedId === blk.id ? activeSuggestions : []
                            }
                            activeSuggestionIdx={suggestionIdx}
                            onSelectSuggestion={applySuggestion}
                          />
                        );
                      })}
                    </div>

                    <div className="kf-dual-col">
                      {row.right.map((blk) => {
                        const idx = blockIndexById.get(blk.id) ?? 0;
                        return (
                          <AutoGrowBlock
                            key={blk.id}
                            block={blk}
                            spellcheckEnabled={studioConfig.spellcheck !== false}
                            registerRef={(node) => {
                              if (node) blockRefs.current[blk.id] = node;
                              else delete blockRefs.current[blk.id];
                            }}
                            isFocused={focusedId === blk.id}
                            isSelectedAi={selectedDialogueId === blk.id}
                            isTableReadHighlighted={
                              Boolean(tableReadChar) &&
                              blockSpeakerMap[idx] === tableReadChar
                            }
                            onFocus={() => {
                              setFocusedId(blk.id);
                              if (blk.type === "dialogue") {
                                setSelectedDialogueId(blk.id);
                              }
                            }}
                            onChangeText={(val) =>
                              handleBlockTextChange(blk.id, val)
                            }
                            onKeyDown={(e) => handleBlockKeyDown(e, idx, blk)}
                            suggestions={
                              focusedId === blk.id ? activeSuggestions : []
                            }
                            activeSuggestionIdx={suggestionIdx}
                            onSelectSuggestion={applySuggestion}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              }

              const block = row.block;
              const idx = blockIndexById.get(block.id) ?? 0;
              return (
                <AutoGrowBlock
                  key={block.id}
                  block={block}
                  spellcheckEnabled={studioConfig.spellcheck !== false}
                  registerRef={(node) => {
                    if (node) blockRefs.current[block.id] = node;
                    else delete blockRefs.current[block.id];
                  }}
                  isFocused={focusedId === block.id}
                  isSelectedAi={selectedDialogueId === block.id}
                  isTableReadHighlighted={
                    Boolean(tableReadChar) &&
                    blockSpeakerMap[idx] === tableReadChar
                  }
                  onFocus={() => {
                    setFocusedId(block.id);
                    if (block.type === "dialogue") {
                      setSelectedDialogueId(block.id);
                    }
                  }}
                  onChangeText={(val) => handleBlockTextChange(block.id, val)}
                  onKeyDown={(e) => handleBlockKeyDown(e, idx, block)}
                  suggestions={
                    focusedId === block.id ? activeSuggestions : []
                  }
                  activeSuggestionIdx={suggestionIdx}
                  onSelectSuggestion={applySuggestion}
                />
              );
            })}
            </div>
            ))}
          </div>
        </section>

        {/* Right Pane: Collapsible AI Assistant */}
        {aiSidebarOpen && (
          <aside className="kf-inspector-pane">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <strong style={{ fontSize: "13px" }}>AI Assistant</strong>
              <button
                type="button"
                onClick={() => setAiSidebarOpen(false)}
                className="kf-delete-icon-btn"
                title="Hide AI Sidebar"
              >
                <span className="material-symbols-outlined" style={{ fontSize: 18 }}>
                  close
                </span>
              </button>
            </div>

            <div className="kf-inspector-tabs">
              <button
                type="button"
                onClick={() => {
                  setInspectorTab("dialogue");
                  setAiError("");
                }}
                className={`kf-inspector-tab ${
                  inspectorTab === "dialogue" ? "active" : ""
                }`}
              >
                Dialogue
              </button>
              <button
                type="button"
                onClick={() => {
                  setInspectorTab("write");
                  setAiError("");
                }}
                className={`kf-inspector-tab ${
                  inspectorTab === "write" ? "active" : ""
                }`}
              >
                Write
              </button>
              <button
                type="button"
                onClick={() => {
                  setInspectorTab("vision");
                  setAiError("");
                }}
                className={`kf-inspector-tab ${
                  inspectorTab === "vision" ? "active" : ""
                }`}
              >
                Vision
              </button>
              <button
                type="button"
                onClick={() => {
                  setInspectorTab("linter");
                  setAiError("");
                }}
                className={`kf-inspector-tab ${
                  inspectorTab === "linter" ? "active" : ""
                }`}
              >
                Linter
              </button>
            </div>

            {inspectorTab === "dialogue" && (
              <div className="kf-ai-card kf-popover-enter">
                <strong style={{ fontSize: "13.5px", display: "block" }}>
                  Context Dialogue Analysis
                </strong>
                <p
                  style={{
                    fontSize: "12px",
                    color: "var(--ink-secondary)",
                    margin: "4px 0 12px",
                  }}
                >
                  {selectedDialogueBlock && selectedDialogueBlock.text.trim()
                    ? `${selectedDialogueBlock.speaker}: "${selectedDialogueBlock.text}"`
                    : "Click inside any Dialogue line to analyze its story context and suggest different approaches in the screenplay’s language."}
                </p>

                {selectedDialogueBlock && selectedDialogueBlock.text.trim() && (
                  <>
                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={handleAnalyzeDialogueContext}
                      className="kf-btn-amber kf-btn-transition"
                      style={{ width: "100%", justifyContent: "center" }}
                    >
                      {aiLoading
                        ? "Analyzing Full Screenplay..."
                        : "Analyze & Suggest Better Lines"}
                    </button>

                    {contextNote && (
                      <div
                        style={{
                          marginTop: 12,
                          padding: "9px 11px",
                          borderRadius: "var(--radius-md)",
                          background: "var(--ai-tint)",
                          color: "var(--ink-primary)",
                          fontSize: "12px",
                          lineHeight: 1.45,
                        }}
                      >
                        {contextNote}
                      </div>
                    )}

                    {altTakes.map((take, i) => (
                      <div key={i} className="kf-take-card">
                        <div
                          style={{
                            fontSize: "11px",
                            color: "var(--ai-primary)",
                            fontWeight: 600,
                            marginBottom: "4px",
                          }}
                        >
                          {take.reason}
                        </div>
                        <div
                          style={{
                            fontFamily: "var(--font-script)",
                            fontSize: "12px",
                            marginBottom: "8px",
                          }}
                        >
                          {take.line}
                        </div>
                        <button
                          type="button"
                          onClick={() => applyAltTake(take.line)}
                          className="kf-mini-btn primary"
                        >
                          Replace Line
                        </button>
                      </div>
                    ))}
                  </>
                )}

                {aiError && <div className="kf-error-banner">{aiError}</div>}
              </div>
            )}

            {inspectorTab === "write" && (
              <div className="kf-ai-card kf-popover-enter">
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 8,
                  }}
                >
                  <strong style={{ fontSize: "13.5px" }}>
                    Prompt to Script
                  </strong>
                  <span
                    style={{
                      fontFamily: "var(--font-script)",
                      fontSize: "11px",
                      color:
                        genUsage.remaining > 0
                          ? "var(--ink-secondary)"
                          : "#b91c1c",
                      fontWeight: 700,
                    }}
                  >
                    {genUsage.remaining}/{genUsage.limit} LEFT
                  </span>
                </div>

                <form onSubmit={handleWriteFromPrompt}>
                  <div className="kf-field-group">
                    <label>Output Format</label>
                    <select
                      className="kf-select"
                      value={writeScope}
                      onChange={(e) => setWriteScope(e.target.value)}
                    >
                      <option value="scene">Single Scene</option>
                      <option value="dialogue">Dialogue Exchange</option>
                      <option value="screenplay">Short Screenplay (3-5 Scenes)</option>
                    </select>
                  </div>

                  <div className="kf-field-group">
                    <label>Prompt</label>
                    <textarea
                      className="kf-textarea"
                      rows={4}
                      placeholder="Describe the characters, setting, conflict, or story premise..."
                      value={writePrompt}
                      onChange={(e) => setWritePrompt(e.target.value)}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={
                      aiLoading ||
                      genUsage.remaining <= 0 ||
                      !writePrompt.trim()
                    }
                    className="kf-btn-amber kf-btn-transition"
                    style={{ width: "100%", justifyContent: "center" }}
                  >
                    {aiLoading
                      ? "Writing to Sheet..."
                      : genUsage.remaining <= 0
                      ? "Generation Limit Reached"
                      : "Write onto Sheet"}
                  </button>
                </form>

                {aiError && <div className="kf-error-banner">{aiError}</div>}
              </div>
            )}

            {inspectorTab === "vision" && (
              <div className="kf-ai-card kf-popover-enter">
                <strong style={{ fontSize: "13.5px", display: "block" }}>
                  Image to Action
                </strong>
                <p
                  style={{
                    fontSize: "12px",
                    color: "var(--ink-secondary)",
                    margin: "4px 0 12px",
                  }}
                >
                  Upload a storyboard frame or set photo to translate it into
                  screenplay action.
                </p>

                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: "none" }}
                  onChange={handleImageSelected}
                />

                <div
                  className="kf-image-dropzone"
                  onClick={() => imageInputRef.current?.click()}
                >
                  {imageData ? (
                    <>
                      <img
                        src={imageData.previewUrl}
                        alt={imageData.name}
                        className="kf-image-preview"
                      />
                      <div
                        style={{
                          fontSize: "11.5px",
                          color: "var(--ink-secondary)",
                        }}
                      >
                        {imageData.name}
                      </div>
                    </>
                  ) : (
                    <>
                      <span
                        className="material-symbols-outlined"
                        style={{ fontSize: 26, color: "var(--ai-primary)" }}
                      >
                        add_photo_alternate
                      </span>
                      <div
                        style={{
                          fontSize: "12px",
                          fontWeight: 600,
                          marginTop: 4,
                        }}
                      >
                        Select Image
                      </div>
                    </>
                  )}
                </div>

                <div className="kf-field-group">
                  <label>Focus</label>
                  <textarea
                    className="kf-textarea"
                    rows={2}
                    value={imagePrompt}
                    onChange={(e) => setImagePrompt(e.target.value)}
                  />
                </div>

                <button
                  type="button"
                  disabled={aiLoading || !imageData}
                  onClick={handleAnalyzeImage}
                  className="kf-btn-amber kf-btn-transition"
                  style={{ width: "100%", justifyContent: "center" }}
                >
                  {aiLoading ? "Analyzing Image..." : "Analyze Image"}
                </button>

                {imageAnalysis && (
                  <div className="kf-take-card">
                    <p
                      style={{
                        fontSize: "12px",
                        margin: "0 0 10px",
                        lineHeight: 1.5,
                      }}
                    >
                      {imageAnalysis.analysis}
                    </p>
                    {imageAnalysis.suggestedAction && (
                      <>
                        <div
                          style={{
                            fontFamily: "var(--font-script)",
                            fontSize: "11.5px",
                            background: "var(--bg-elevated)",
                            padding: "8px",
                            borderRadius: "var(--radius-sm)",
                            border: "1px solid var(--border-hairline)",
                            marginBottom: "8px",
                          }}
                        >
                          {imageAnalysis.suggestedAction}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            insertActionParagraph(imageAnalysis.suggestedAction)
                          }
                          className="kf-mini-btn primary"
                        >
                          Insert as Action Line
                        </button>
                      </>
                    )}
                  </div>
                )}

                {aiError && <div className="kf-error-banner">{aiError}</div>}
              </div>
            )}

            {inspectorTab === "linter" && (
              <div className="kf-ai-card kf-popover-enter">
                <strong style={{ fontSize: "13.5px", display: "block" }}>
                  Scene Diagnostics
                </strong>
                <p
                  style={{
                    fontSize: "12px",
                    color: "var(--ink-secondary)",
                    margin: "4px 0 12px",
                  }}
                >
                  Check pacing, subtext, and formatting on the active scene.
                </p>

                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={handleRunLinter}
                  className="kf-btn-outline kf-btn-transition"
                  style={{ width: "100%", justifyContent: "center" }}
                >
                  {aiLoading ? "Checking Scene..." : "Run Diagnostics"}
                </button>

                {linterNotes.map((note, idx) => (
                  <div key={idx} className="kf-take-card">
                    <strong
                      style={{
                        fontSize: "11px",
                        color: "var(--amber-primary)",
                        fontFamily: "var(--font-script)",
                      }}
                    >
                      {note.severity}
                    </strong>
                    <p style={{ margin: "4px 0 0", fontSize: "12.5px" }}>
                      {note.message}
                    </p>
                  </div>
                ))}

                {aiError && <div className="kf-error-banner">{aiError}</div>}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Title Page Modal */}
      {showTitlePageModal && (
        <div
          className="kf-modal-backdrop"
          onClick={() => setShowTitlePageModal(false)}
        >
          <div
            className="kf-modal-card kf-popover-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 14,
              }}
            >
              <h2 style={{ margin: 0, fontSize: "18px" }}>
                Project Name &amp; Title Page
              </h2>
              <button
                type="button"
                onClick={() => setShowTitlePageModal(false)}
                className="kf-delete-icon-btn"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <form onSubmit={handleSaveTitlePage}>
              <div className="kf-field-group">
                <label>Project Name / Screenplay Title</label>
                <input
                  className="kf-input"
                  value={titlePage.title}
                  onChange={(e) =>
                    setTitlePage({ ...titlePage, title: e.target.value })
                  }
                />
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 12,
                }}
              >
                <div className="kf-field-group">
                  <label>Credit</label>
                  <input
                    className="kf-input"
                    placeholder="Written by"
                    value={titlePage.credit}
                    onChange={(e) =>
                      setTitlePage({ ...titlePage, credit: e.target.value })
                    }
                  />
                </div>
                <div className="kf-field-group">
                  <label>Author</label>
                  <input
                    className="kf-input"
                    placeholder="Your Name"
                    value={titlePage.author}
                    onChange={(e) =>
                      setTitlePage({ ...titlePage, author: e.target.value })
                    }
                  />
                </div>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 12,
                }}
              >
                <div className="kf-field-group">
                  <label>Source Material (Optional)</label>
                  <input
                    className="kf-input"
                    placeholder="Based on..."
                    value={titlePage.source}
                    onChange={(e) =>
                      setTitlePage({ ...titlePage, source: e.target.value })
                    }
                  />
                </div>
                <div className="kf-field-group">
                  <label>Draft Date</label>
                  <input
                    className="kf-input"
                    value={titlePage.draftDate}
                    onChange={(e) =>
                      setTitlePage({ ...titlePage, draftDate: e.target.value })
                    }
                  />
                </div>
              </div>

              <div className="kf-field-group">
                <label>Contact Details</label>
                <textarea
                  className="kf-textarea"
                  rows={2}
                  placeholder="Email, phone, or representation..."
                  value={titlePage.contact}
                  onChange={(e) =>
                    setTitlePage({ ...titlePage, contact: e.target.value })
                  }
                />
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: 10,
                  marginTop: 18,
                }}
              >
                <button
                  type="button"
                  onClick={() => setShowTitlePageModal(false)}
                  className="kf-btn-outline"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="kf-btn-amber kf-btn-transition"
                >
                  Save Title Page
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Draft Snapshots Modal */}
      {showSnapshotsModal && (
        <div
          className="kf-modal-backdrop"
          onClick={() => setShowSnapshotsModal(false)}
        >
          <div
            className="kf-modal-card kf-popover-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 14,
              }}
            >
              <h2 style={{ margin: 0, fontSize: "18px" }}>Draft Snapshots</h2>
              <button
                type="button"
                onClick={() => setShowSnapshotsModal(false)}
                className="kf-delete-icon-btn"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <form
              onSubmit={handleCreateSnapshot}
              style={{ display: "flex", gap: 8, marginBottom: 16 }}
            >
              <input
                className="kf-input"
                placeholder="Checkpoint name (e.g. First Complete Draft)..."
                value={snapshotLabel}
                onChange={(e) => setSnapshotLabel(e.target.value)}
              />
              <button
                type="submit"
                className="kf-btn-amber kf-btn-transition"
                style={{ whiteSpace: "nowrap" }}
              >
                Save Snapshot
              </button>
            </form>

            {snapshots.length === 0 ? (
              <p style={{ fontSize: "13px", color: "var(--ink-secondary)" }}>
                No snapshots saved for this script yet.
              </p>
            ) : (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  maxHeight: 320,
                  overflowY: "auto",
                }}
              >
                {snapshots.map((snap) => (
                  <div
                    key={snap.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 10,
                      padding: "10px 12px",
                      borderRadius: "var(--radius-md)",
                      border: "1px solid var(--border-hairline)",
                      background: "var(--bg-canvas)",
                    }}
                  >
                    <div>
                      <strong style={{ display: "block", fontSize: "13px" }}>
                        {snap.label}
                      </strong>
                      <span
                        style={{
                          fontFamily: "var(--font-script)",
                          fontSize: "11px",
                          color: "var(--ink-muted)",
                        }}
                      >
                        {snap.createdAt} • {snap.pages}p • {snap.words} words
                      </span>
                    </div>

                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        onClick={() => handleRestoreSnapshot(snap)}
                        className="kf-mini-btn primary"
                      >
                        Restore
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSnapshots(deleteDraftSnapshot(id, snap.id))
                        }
                        className="kf-delete-icon-btn"
                      >
                        <span
                          className="material-symbols-outlined"
                          style={{ fontSize: 16 }}
                        >
                          delete
                        </span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </StudioShell>
  );
}
