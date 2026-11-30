import React, { useState, useRef } from "react";
import { Link } from "react-router-dom";
import StudioShell from "../components/StudioShell";
import {
  getAiConfig,
  saveAiConfig,
  pingAiConnection,
  exportWorkspaceBackup,
  importWorkspaceBackup,
} from "../api/client";
import "./AiPrivacySettings.css";

export default function AiPrivacySettings() {
  const [config, setConfig] = useState(getAiConfig);
  const [pingResult, setPingResult] = useState(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [backupNotice, setBackupNotice] = useState("");
  const restoreInputRef = useRef(null);

  const handleSave = () => {
    const saved = saveAiConfig(config);
    setConfig(saved);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2400);
  };

  const handleTestConnection = async () => {
    setPingResult({ status: "testing" });
    try {
      const res = await pingAiConnection();
      if (res.connected) {
        setPingResult({
          status: "ok",
          text: `Connected (${res.latencyMs}ms)`,
        });
      } else {
        setPingResult({
          status: "err",
          text: res.error || "Unable to connect to Ollama",
        });
      }
    } catch {
      setPingResult({
        status: "err",
        text: "Backend server offline — start backend with npm run dev",
      });
    }
  };

  const handleRestoreFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        importWorkspaceBackup(String(evt.target?.result || ""));
        setConfig(getAiConfig());
        setBackupNotice("Workspace backup restored.");
      } catch {
        setBackupNotice("Invalid backup JSON file.");
      }
    };
    reader.readAsText(file);
  };

  return (
    <StudioShell activeSlugline="Settings">
      <div className="kf-settings-wrap kf-page-enter">
        <div className="kf-settings-top">
          <Link to="/library" className="kf-back-link">
            <span className="material-symbols-outlined" style={{ fontSize: 17 }}>
              arrow_back
            </span>
            <span>Back to Project Scripts</span>
          </Link>

          <button
            type="button"
            onClick={handleSave}
            className="kf-btn-amber kf-btn-transition"
          >
            <span className="material-symbols-outlined" style={{ fontSize: 17 }}>
              check
            </span>
            <span>{savedNotice ? "Settings Saved" : "Save Settings"}</span>
          </button>
        </div>

        {/* AI Assistant & Generation Limits */}
        <div className="kf-settings-card">
          <h2 style={{ margin: "0 0 14px", fontSize: "17px" }}>
            AI Assistant
          </h2>

          <div className="kf-field-group" style={{ maxWidth: 360 }}>
            <label>Prompt Generations Allowed Per Script</label>
            <select
              className="kf-select"
              value={config.maxGenerationsPerScript}
              onChange={(e) =>
                setConfig({
                  ...config,
                  maxGenerationsPerScript: Number(e.target.value),
                })
              }
            >
              <option value={3}>3 generations per script</option>
              <option value={5}>5 generations per script</option>
              <option value={10}>10 generations per script</option>
            </select>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              marginTop: 14,
            }}
          >
            <button
              type="button"
              onClick={handleTestConnection}
              className="kf-btn-outline kf-btn-transition"
            >
              Test Connection
            </button>

            {pingResult && (
              <span
                style={{
                  fontFamily: "var(--font-script)",
                  fontSize: "12px",
                  color:
                    pingResult.status === "ok"
                      ? "var(--success)"
                      : pingResult.status === "err"
                      ? "var(--amber-primary)"
                      : "var(--ink-muted)",
                }}
              >
                {pingResult.status === "testing"
                  ? "Checking connection..."
                  : pingResult.text}
              </span>
            )}
          </div>
        </div>

        {/* Editor Typography & Formatting */}
        <div className="kf-settings-card">
          <h2 style={{ margin: "0 0 12px", fontSize: "17px" }}>
            Editor &amp; Formatting
          </h2>

          <div className="kf-settings-grid-2">
            <div className="kf-field-group" style={{ marginBottom: 0 }}>
              <label>Script Font Size</label>
              <select
                className="kf-select"
                value={config.scriptFontSize}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    scriptFontSize: Number(e.target.value),
                  })
                }
              >
                <option value={14}>14 px</option>
                <option value={15}>15 px (Standard)</option>
                <option value={16}>16 px</option>
              </select>
            </div>

            <div className="kf-field-group" style={{ marginBottom: 0 }}>
              <label>Auto-Save Delay</label>
              <select
                className="kf-select"
                value={config.autosaveDelayMs}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    autosaveDelayMs: Number(e.target.value),
                  })
                }
              >
                <option value={150}>150 ms</option>
                <option value={300}>300 ms</option>
                <option value={800}>800 ms</option>
              </select>
            </div>
          </div>

          <div style={{ marginTop: 14 }}>
            {[
              {
                key: "autoCapitalize",
                title: "Auto-Capitalize Scene Headings & Character Cues",
                desc: "Automatically format INT./EXT. sluglines, transitions, and character names in uppercase.",
              },
              {
                key: "spellcheck",
                title: "Browser Spellcheck on Action & Dialogue",
                desc: "Highlight spelling errors while keeping character cues and sluglines clean.",
              },
              {
                key: "sceneScopedOnly",
                title: "Strict Scene-Scoped Context",
                desc: "Send only the active scene boundary to the AI assistant instead of the entire script.",
              },
            ].map((item) => (
              <div key={item.key} className="kf-toggle-row">
                <div>
                  <strong style={{ display: "block", fontSize: "13.5px" }}>
                    {item.title}
                  </strong>
                  <span
                    style={{ fontSize: "12.5px", color: "var(--ink-secondary)" }}
                  >
                    {item.desc}
                  </span>
                </div>
                <input
                  type="checkbox"
                  className="kf-checkbox"
                  checked={Boolean(config[item.key])}
                  onChange={(e) =>
                    setConfig({ ...config, [item.key]: e.target.checked })
                  }
                />
              </div>
            ))}
          </div>
        </div>

        {/* Workspace Archive & Restore */}
        <div className="kf-settings-card">
          <h2 style={{ margin: "0 0 6px", fontSize: "17px" }}>
            Workspace Backup
          </h2>
          <p
            style={{
              margin: "0 0 14px",
              color: "var(--ink-secondary)",
              fontSize: "13px",
            }}
          >
            Export all local scripts and settings as a JSON file or restore from
            a backup.
          </p>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <button
              type="button"
              onClick={exportWorkspaceBackup}
              className="kf-btn-outline kf-btn-transition"
            >
              Export Backup JSON
            </button>

            <input
              ref={restoreInputRef}
              type="file"
              accept=".json"
              style={{ display: "none" }}
              onChange={handleRestoreFile}
            />
            <button
              type="button"
              onClick={() => restoreInputRef.current?.click()}
              className="kf-btn-outline kf-btn-transition"
            >
              Restore Backup JSON
            </button>
          </div>

          {backupNotice && (
            <p
              style={{
                marginTop: 10,
                fontSize: "12.5px",
                color: "var(--success)",
                fontWeight: 500,
              }}
            >
              {backupNotice}
            </p>
          )}
        </div>
      </div>
    </StudioShell>
  );
}