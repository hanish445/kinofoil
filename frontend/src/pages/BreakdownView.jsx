import React, { useEffect, useState, useMemo } from "react";
import { useParams, Link } from "react-router-dom";
import StudioShell from "../components/StudioShell";
import { fetchScript, parseFountainClient } from "../api/client";
import "./BreakdownView.css";

export default function BreakdownView() {
  const { id } = useParams();
  const [script, setScript] = useState(null);
  const [selectedCharacter, setSelectedCharacter] = useState("ALL");

  useEffect(() => {
    fetchScript(id).then((data) => {
      if (data) setScript(data);
    });
  }, [id]);

  const parsed = useMemo(
    () => parseFountainClient(script?.content || ""),
    [script]
  );

  const intCount = parsed.scenes.filter((s) => s.setting === "INTERIOR").length;
  const nightCount = parsed.scenes.filter((s) => s.timeOfDay === "NIGHT").length;
  const maxDialogue = parsed.characters[0]?.dialogueBlocks || 1;

  const visibleScenes = parsed.scenes.filter((scene) => {
    if (selectedCharacter === "ALL") return true;
    return scene.characters.includes(selectedCharacter);
  });

  return (
    <StudioShell
      scriptId={id}
      activeSlugline={script?.title || "Breakdown & Cast"}
    >
      <div className="kf-breakdown-wrap kf-page-enter">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
            flexWrap: "wrap",
            gap: 16,
          }}
        >
          <div>
            <span className="kf-section-tag">Automated Production Telemetry</span>
            <h1 className="kf-library-title">Breakdown &amp; Cast Stripboard</h1>
            <p style={{ color: "var(--ink-secondary)", margin: 0 }}>
              Extracted automatically from your Fountain AST. Click any speaking
              role to filter their shooting schedule.
            </p>
          </div>

          <Link
            to={`/editor/${id}`}
            className="kf-btn-outline kf-btn-transition"
          >
            Return to Manuscript
          </Link>
        </div>

        {/* 4 Production KPIs */}
        <div className="kf-kpi-grid">
          <div className="kf-kpi-card">
            <div className="kf-kpi-label">Total Scenes</div>
            <div className="kf-kpi-value">{parsed.stats.sceneCount}</div>
          </div>
          <div className="kf-kpi-card">
            <div className="kf-kpi-label">Speaking Cast</div>
            <div className="kf-kpi-value">{parsed.characters.length}</div>
          </div>
          <div className="kf-kpi-card">
            <div className="kf-kpi-label">INT / EXT Ratio</div>
            <div className="kf-kpi-value">
              {intCount} / {Math.max(0, parsed.scenes.length - intCount)}
            </div>
          </div>
          <div className="kf-kpi-card">
            <div className="kf-kpi-label">Night Shoots</div>
            <div className="kf-kpi-value">{nightCount}</div>
          </div>
        </div>

        <div className="kf-breakdown-columns">
          {/* Left Cast Roster */}
          <div className="kf-cast-panel">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <strong style={{ fontSize: "15px" }}>Speaking Cast</strong>
              {selectedCharacter !== "ALL" && (
                <button
                  type="button"
                  onClick={() => setSelectedCharacter("ALL")}
                  className="kf-mini-btn"
                >
                  Show All
                </button>
              )}
            </div>

            {parsed.characters.map((char) => {
              const pct = Math.round((char.dialogueBlocks / maxDialogue) * 100);
              const active = selectedCharacter === char.name;
              return (
                <div
                  key={char.name}
                  onClick={() =>
                    setSelectedCharacter(active ? "ALL" : char.name)
                  }
                  className={`kf-cast-row ${active ? "selected" : ""}`}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontFamily: "var(--font-script)",
                      fontSize: "12px",
                      fontWeight: 700,
                    }}
                  >
                    <span>{char.name}</span>
                    <span>{char.dialogueBlocks} CUES</span>
                  </div>
                  <div className="kf-progress-track">
                    <div
                      className="kf-progress-fill"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Scene Stripboard */}
          <div className="kf-stripboard-panel">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <strong style={{ fontSize: "15px" }}>
                Production Stripboard ({visibleScenes.length} Scenes)
              </strong>
              <span
                style={{
                  fontFamily: "var(--font-script)",
                  fontSize: "11px",
                  color: "var(--ink-muted)",
                }}
              >
                AMBER = DAY • COBALT = NIGHT
              </span>
            </div>

            {visibleScenes.map((scene) => (
              <div
                key={scene.id}
                className={`kf-strip-row ${
                  scene.timeOfDay === "NIGHT" ? "night" : "day"
                }`}
              >
                <strong>SC {String(scene.number).padStart(2, "0")}</strong>
                <div>
                  <div style={{ fontWeight: 700 }}>{scene.slugline}</div>
                  <div style={{ fontSize: "11px", color: "var(--ink-muted)" }}>
                    Cast:{" "}
                    {scene.characters.length
                      ? scene.characters.join(", ")
                      : "Silent / Action"}
                  </div>
                </div>
                <span>{scene.setting}</span>
                <span style={{ textAlign: "right" }}>P.{scene.page}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </StudioShell>
  );
}