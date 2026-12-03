const express = require("express");
const router = express.Router();
const {
  generateOllamaText,
  checkOllamaStatus,
  parseJsonSafe,
} = require("../services/ollamaService");

function normalizeDialogue(line) {
  return String(line || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function similarDialogue(left, right) {
  const a = normalizeDialogue(left);
  const b = normalizeDialogue(right);
  if (!a || !b) return true;
  if (a === b) return true;
  const tokensA = new Set(a.split(/\s+/));
  const tokensB = new Set(b.split(/\s+/));
  const overlap = [...tokensA].filter((token) => tokensB.has(token)).length;
  const jaccard = overlap / new Set([...tokensA, ...tokensB]).size;
  if (jaccard >= 0.84) return true;

  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = previous[0];
    previous[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = previous[j];
      previous[j] = Math.min(
        previous[j] + 1,
        previous[j - 1] + 1,
        diagonal + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
      diagonal = above;
    }
  }
  return 1 - previous[b.length] / Math.max(a.length, b.length) >= 0.88;
}

function distinctTakes(takes, original, already = []) {
  const accepted = [...already];
  for (const take of Array.isArray(takes) ? takes : []) {
    const line = String(take?.line || "").trim();
    if (!line || similarDialogue(line, original) || accepted.some((item) => similarDialogue(line, item.line))) continue;
    accepted.push({ reason: String(take.reason || "A different response shaped by the full story context."), line });
    if (accepted.length === 3) break;
  }
  return accepted;
}

// POST /api/ai/ping
router.post("/ping", async (req, res) => {
  const started = Date.now();
  try {
    const info = await checkOllamaStatus(req.body?.config || {});
    res.json({
      connected: true,
      model: info.model,
      latencyMs: Date.now() - started,
    });
  } catch (err) {
    res.status(200).json({
      connected: false,
      error: err.message || "Unable to connect to Ollama",
    });
  }
});

// POST /api/ai/alt-takes
router.post("/alt-takes", async (req, res) => {
  const { character, dialogue, sceneContext, config } = req.body || {};

  try {
    const systemPrompt = `You are a screenplay editor. Read and reason over the COMPLETE screenplay, not only the selected scene. Locate the selected moment, then track the preceding events, stakes, speaker's goal, relationships, established facts, and the speaker's voice. Detect the dominant language of the screenplay's spoken dialogue and write all suggested lines naturally in that language.
Privately decide what the speaker is trying to achieve in this moment. Give three genuinely different ways to achieve that same dramatic purpose: one can use subtext or evasion, one can use a distinct emotional tactic such as humor, challenge, or reassurance when it fits the character, and one can use a different image or direct approach. Preserve continuity and intent, but do not merely paraphrase, lightly edit, or repeat the original. Do not copy a full clause from the original. Make the three lines distinct from each other.
Provide a concise 1-2 sentence analysis grounded in specific story context, then the three spoken lines.
Return ONLY valid JSON:
{
  "contextNote": "1-2 sentence analysis grounded in the full screenplay.",
  "takes": [
    { "reason": "Why this version works in context", "line": "Improved spoken dialogue without character name" }
  ]
}`;
    const userPrompt = `SPEAKER: ${character || "CHARACTER"}
ORIGINAL LINE: "${dialogue || ""}"

COMPLETE SCREENPLAY (use all scenes to understand context and continuity):
${sceneContext || "No screenplay context provided."}`;
    const first = await generateOllamaText({ systemPrompt, userPrompt, overrideConfig: config || {}, jsonMode: true });
    const parsed = parseJsonSafe(first.text);
    let takes = distinctTakes(parsed.takes, dialogue);
    let contextNote = parsed.contextNote || "";

    if (takes.length < 3) {
      const retry = await generateOllamaText({
        systemPrompt: `${systemPrompt}\nThe previous attempt repeated or closely copied the original or another option. Create fresh lines using different tactics. Do not use any of the rejected lines.`,
        userPrompt: `${userPrompt}\n\nREJECTED LINES THAT MUST NOT APPEAR:\n${[dialogue, ...takes.map((take) => take.line)].join("\n")}`,
        overrideConfig: config || {},
        jsonMode: true,
      });
      const retryParsed = parseJsonSafe(retry.text);
      takes = distinctTakes(retryParsed.takes, dialogue, takes);
      contextNote = contextNote || retryParsed.contextNote || "";
    }

    if (!takes.length) {
      return res.status(502).json({ error: "The model repeated the original line. Try again for new dialogue approaches." });
    }
    res.json({
      contextNote,
      takes,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/ai/write-script
router.post("/write-script", async (req, res) => {
  const { prompt, scope, existingContent, config } = req.body || {};

  if (!prompt || !prompt.trim()) {
    return res.status(400).json({ error: "Please enter a writing prompt." });
  }

  const scopeGuidance =
    scope === "dialogue"
      ? "Write a focused dialogue exchange between characters (include uppercase CHARACTER cues, optional parentheticals, and spoken dialogue)."
      : scope === "screenplay"
      ? "Write a complete, compact multi-scene short screenplay (3 to 5 scenes) with clear dramatic arc, uppercase SLUGLINES, concise present-tense action, and crisp dialogue."
      : "Write a single complete screenplay scene with an uppercase SLUGLINE, visual present-tense action, uppercase CHARACTER cues, and sharp dialogue.";

  try {
    const result = await generateOllamaText({
      systemPrompt: `You are a professional screenwriter writing directly in Fountain screenplay format.
${scopeGuidance}
Rules:
- Output ONLY clean plain-text Fountain screenplay formatting (no markdown code fences, no commentary before or after).
- Use uppercase scene headings (INT./EXT. LOCATION - DAY/NIGHT), present-tense visual action lines, and uppercase character names above dialogue.
- If existing script context is provided, maintain character names and continuity.`,
      userPrompt: `WRITER PROMPT:
${prompt.trim()}

EXISTING SCRIPT CONTEXT (if any):
${(existingContent || "").slice(-2500) || "(Blank sheet)"}`,
      overrideConfig: config || {},
    });

    const cleanFountain = result.text
      .replace(/^```[\w]*\n?|\n?```$/g, "")
      .trim();

    res.json({ fountainText: cleanFountain });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/ai/analyze-image
router.post("/analyze-image", async (req, res) => {
  const { imageBase64, mimeType, prompt, sceneContext, config } = req.body || {};

  if (!imageBase64) {
    return res.status(400).json({ error: "No image payload provided" });
  }

  try {
    const result = await generateOllamaText({
      systemPrompt: `You are a film director and cinematographer assisting a screenwriter.
Examine the uploaded storyboard frame or location photo carefully and connect it to the active scene context.
Return ONLY valid JSON:
{
  "analysis": "2-3 sentences analyzing framing, lighting, mood, and visual details.",
  "suggestedAction": "A crisp, present-tense screenplay Action paragraph translating this image onto the page."
}`,
      userPrompt: `REQUEST: ${prompt || "Translate this frame into screenplay action."}

ACTIVE SCENE CONTEXT:
${sceneContext || "(Blank sheet)"}`,
      imagePart: {
        data: imageBase64,
        mimeType: mimeType || "image/jpeg",
      },
      overrideConfig: config || {},
      jsonMode: true,
    });

    const parsed = parseJsonSafe(result.text);
    res.json({
      analysis: parsed.analysis || result.text,
      suggestedAction: parsed.suggestedAction || "",
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/ai/linter
router.post("/linter", async (req, res) => {
  const { sceneText, config } = req.body || {};

  try {
    const result = await generateOllamaText({
      systemPrompt: `You are a screenplay continuity and pacing editor. Analyze ONLY the provided scene for formatting accuracy, visual action clarity, and dramatic tension.
Return ONLY valid JSON:
{
  "issues": [
    { "severity": "Pacing | Continuity | Subtext | Formatting", "message": "Concise, actionable note in 1-2 sentences." }
  ]
}`,
      userPrompt: `SCENE TO INSPECT:\n${sceneText || "(Blank scene)"}`,
      overrideConfig: config || {},
      jsonMode: true,
    });

    const parsed = parseJsonSafe(result.text);
    res.json({
      issues: Array.isArray(parsed.issues) ? parsed.issues : [],
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/ai/chat
router.post("/chat", async (req, res) => {
  const { message, sceneContext, config } = req.body || {};

  try {
    const result = await generateOllamaText({
      systemPrompt:
        "You are a scene-scoped screenwriting assistant. Keep responses concise (2-4 sentences) and grounded in the active scene.",
      userPrompt: `ACTIVE SCENE:\n${sceneContext || "(Blank scene)"}\n\nQUESTION:\n${message || ""}`,
      overrideConfig: config || {},
    });

    res.json({ reply: result.text });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/ai/draft-beat
router.post("/draft-beat", async (req, res) => {
  const { beat, config } = req.body || {};

  try {
    const result = await generateOllamaText({
      systemPrompt:
        "You are a professional screenwriter. Expand the provided story beat card into a concise, properly formatted Fountain screenplay scene (uppercase slugline, visual present-tense action, uppercase character cues, and crisp dialogue). Output ONLY plain Fountain screenplay text with no markdown fences.",
      userPrompt: `ACT: ${beat?.act || "ACT I"}
SLUGLINE: ${beat?.slugline || "INT. LOCATION - NIGHT"}
SYNOPSIS: ${beat?.synopsis || "A tense turning point."}
CHARACTERS: ${(beat?.characters || []).join(", ") || "ELENA, MARCUS"}`,
      overrideConfig: config || {},
    });

    res.json({
      fountainScene: result.text.replace(/^```[\w]*\n?|\n?```$/g, "").trim(),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
