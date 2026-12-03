const express = require("express");
const router = express.Router();
const {
  readScripts,
  writeScripts,
  enrichScript,
} = require("../services/scriptStore");

// GET /api/scripts
router.get("/", (req, res) => {
  const list = readScripts().map(enrichScript);
  res.json(list);
});

// GET /api/scripts/:id
router.get("/:id", (req, res) => {
  const list = readScripts();
  const found = list.find((s) => s.id === req.params.id);
  if (!found) {
    return res.status(404).json({ error: "Screenplay not found" });
  }
  res.json(enrichScript(found));
});

// POST /api/scripts
router.post("/", (req, res) => {
  const list = readScripts();
  const body = req.body || {};

  const newScript = {
    id: body.id || `script-${Date.now()}`,
    title: body.title || "Untitled Screenplay",
    format: body.format || ".fountain",
    draftLabel: body.draftLabel || "Draft 1.0",
    category: body.category || "Feature Films",
    logline: body.logline || "",
    updatedAt: "Created just now",
    content: body.content ?? "",
    blocks: Array.isArray(body.blocks) ? body.blocks : undefined,
    titlePage: body.titlePage || undefined,
    beats: Array.isArray(body.beats) ? body.beats : [],
  };

  list.unshift(newScript);
  writeScripts(list);
  res.status(201).json(enrichScript(newScript));
});

// PUT /api/scripts/:id
router.put("/:id", (req, res) => {
  const list = readScripts();
  const idx = list.findIndex((s) => s.id === req.params.id);

  if (idx === -1) {
    return res.status(404).json({ error: "Screenplay not found" });
  }

  list[idx] = {
    ...list[idx],
    ...req.body,
    id: list[idx].id,
    blocks: Array.isArray(req.body?.blocks) ? req.body.blocks : list[idx].blocks,
    updatedAt: "Saved just now",
  };

  writeScripts(list);
  res.json(enrichScript(list[idx]));
});

// DELETE /api/scripts/:id
router.delete("/:id", (req, res) => {
  const list = readScripts();
  const filtered = list.filter((s) => s.id !== req.params.id);
  writeScripts(filtered);
  res.json({ deleted: true, id: req.params.id });
});

module.exports = router;
