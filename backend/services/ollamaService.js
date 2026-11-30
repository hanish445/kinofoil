const OLLAMA_URL = (process.env.OLLAMA_URL || "http://localhost:11434")
  .trim()
  .replace(/\/+$/, "");

const OLLAMA_MODEL = (process.env.OLLAMA_MODEL || "qwen3.5:4b").trim();

function parseJsonSafe(rawText) {
  const cleaned = String(rawText || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error("Unexpected response format from local model. Please try again.");
  }
}

async function generateOllamaText({
  systemPrompt,
  userPrompt,
  imagePart = null,
  jsonMode = false,
}) {
  const userMessage = {
    role: "user",
    content: userPrompt,
  };

  if (imagePart?.data) {
    userMessage.images = [imagePart.data];
  }

  const body = {
    model: OLLAMA_MODEL,
    stream: false,
    think: false,
    options: { temperature: 0.75 },
    messages: [
      { role: "system", content: systemPrompt },
      userMessage,
    ],
  };

  if (jsonMode) {
    body.format = "json";
  }

  let res;
  try {
    res = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(
      `Cannot reach Ollama at ${OLLAMA_URL}. Make sure the Ollama app is running.`
    );
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 404 || String(data.error || "").includes("not found")) {
      throw new Error(
        `Model "${OLLAMA_MODEL}" is not installed yet. Run "ollama pull ${OLLAMA_MODEL}" in your terminal.`
      );
    }
    throw new Error(data.error || `Ollama error (${res.status})`);
  }

  const cleanText = String(data?.message?.content || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim();

  return {
    text: cleanText,
    model: OLLAMA_MODEL,
  };
}

async function checkOllamaStatus() {
  let res;
  try {
    res = await fetch(`${OLLAMA_URL}/api/tags`);
  } catch {
    throw new Error(
      `Cannot reach Ollama at ${OLLAMA_URL}. Start Ollama and try again.`
    );
  }

  if (!res.ok) {
    throw new Error(`Ollama returned status ${res.status}`);
  }

  const data = await res.json().catch(() => ({}));
  const installed = Array.isArray(data.models)
    ? data.models.map((m) => m.name)
    : [];

  const hasModel = installed.some(
    (name) => name === OLLAMA_MODEL || name.startsWith(`${OLLAMA_MODEL}:`)
  );

  if (!hasModel) {
    throw new Error(
      `Ollama is running, but "${OLLAMA_MODEL}" is not pulled yet. Run: ollama pull ${OLLAMA_MODEL}`
    );
  }

  return { model: OLLAMA_MODEL, installed };
}

module.exports = {
  generateOllamaText,
  checkOllamaStatus,
  parseJsonSafe,
};