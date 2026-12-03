require("dotenv").config();
const express = require("express");
const cors = require("cors");

const scriptsRouter = require("./routes/scripts");
const aiRouter = require("./routes/ai");

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json({ limit: "25mb" }));

app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    engine: "Kinofoil Studio Engine v2.4",
    provider: "google-gemini",
    model: process.env.GEMINI_MODEL || "gemini-3.8-flash",
  });
});

app.use("/api/scripts", scriptsRouter);
app.use("/api/ai", aiRouter);

app.listen(PORT, () => {
  console.log(`Kinofoil backend running on http://localhost:${PORT}`);
});
