const express = require("express");
const router = express.Router();
const {
  generateOllamaText,
  checkOllamaStatus,
  parseJsonSafe,
} = require("../services/ollamaService");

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
    const result = await generateOllamaText({
      systemPrompt: `You are an experienced script editor.
Read the FULL ACTIVE SCENE TRANSCRIPT carefully—understand the setting, stakes, preceding action, and emotional tension between characters.
Analyze why the ORIGINAL LINE could be sharper, more natural, or richer in subtext given this exact scene context.
Provide a concise 1-2 sentence analysis of the scene dynamic, followed by 3 improved ways to write the line that fit this specific moment.
Return ONLY valid JSON:
{
  "contextNote": "1-2 sentence analysis of what this moment needs based on the scene.",
  "takes": [
    { "reason": "Why this version works in context", "line": "Improved spoken dialogue without character name" }
  ]
}`,
      userPrompt: `SPEAKER: ${character || "CHARACTER"}
ORIGINAL LINE: "${dialogue || ""}"

FULL ACTIVE SCENE TRANSCRIPT:
${sceneContext || "No additional scene lines."}`,
      overrideConfig: config || {},
      jsonMode: true,
    });

    const parsed = parseJsonSafe(result.text);
    res.json({
      contextNote: parsed.contextNote || "",
      takes: Array.isArray(parsed.takes) ? parsed.takes.slice(0, 3) : [],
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