import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import StudioShell from "../components/StudioShell";
import {
  fetchScript,
  updateScript,
  parseFountainClient,
  draftSceneFromBeat,
} from "../api/client";
import "./BeatBoard.css";

const ACTS = ["ACT I", "ACT II-A", "ACT II-B", "ACT III", "ACT IV"];

export default function BeatBoard() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [script, setScript] = useState(null);
  const [beats, setBeats] = useState([]);
  const [showModal, setShowModal] = useState(false);
  const [draftingId, setDraftingId] = useState(null);

  const [newBeat, setNewBeat] = useState({
    act: "ACT I",
    slugline: "INT. NEW SCENE - NIGHT",
    synopsis: "",
    tag: "",
  });

  useEffect(() => {
    fetchScript(id).then((data) => {
      if (!data) return;
      setScript(data);
      if (Array.isArray(data.beats) && data.beats.length > 0) {
        setBeats(data.beats);
      } else {
        const parsed = parseFountainClient(data.content || "");
        setBeats(
          parsed.scenes.map((s) => ({
            id: s.id,
            act: s.act,
            sceneNumber: s.number,
            pages: `p.${s.page}`,
            slugline: s.slugline,
            synopsis:
              s.rawLines.slice(0, 2).join(" ") ||
              "Scene extracted from manuscript.",
            characters: s.characters,
            tag: null,
          }))
        );
      }
    });
  }, [id]);

  const persistBeats = (nextBeats) => {
    setBeats(nextBeats);
    updateScript(id, { beats: nextBeats });
  };

  const handleAddBeat = (e) => {
    e.preventDefault();
    if (!newBeat.slugline.trim()) return;
    const item = {
      id: `beat-${Date.now()}`,
      act: newBeat.act,
      sceneNumber: beats.length + 1,
      pages: "Draft",
      slugline: newBeat.slugline.toUpperCase(),
      synopsis: newBeat.synopsis || "Dramatic beat card.",
      characters: [],
      tag: newBeat.tag || null,
    };
    persistBeats([...beats, item]);
    setShowModal(false);
    setNewBeat({
      act: "ACT I",
      slugline: "INT. NEW SCENE - NIGHT",
      synopsis: "",
      tag: "",
    });
  };

  const handleDeleteBeat = (beatId) => {
    persistBeats(beats.filter((b) => b.id !== beatId));
  };

  const handleDraftIntoScript = async (beat) => {
    setDraftingId(beat.id);
    let sceneBlock = `\n\n${beat.slugline}\n\n${beat.synopsis}\n\nCHARACTER\nWe can’t stay here. Not after what happened.`;

    try {
      const res = await draftSceneFromBeat(beat);
      if (res.fountainScene) {
        sceneBlock = `\n\n${res.fountainScene}`;
      }
    } catch {
      // Uses structured Fountain template fallback when backend is offline
    }

    const updatedContent = `${(script?.content || "").trimEnd()}${sceneBlock}`;
    await updateScript(id, { content: updatedContent });
    setDraftingId(null);
    navigate(`/editor/${id}`);
  };

  return (
    <StudioShell
      scriptId={id}
      activeSlugline={script?.title || "Beat Board"}
    >
      <div className="kf-beats-wrap kf-page-enter">
        <div className="kf-beats-top">
          <div>
            <h1 className="kf-library-title">Visual Beat Board</h1>
            <p style={{ color: "var(--ink-secondary)", margin: 0 }}>
              Arrange dramatic index cards across acts and expand any beat into
              formatted Fountain dialogue with Google Gemini.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowModal(true)}
            className="kf-btn-amber kf-btn-transition"
          >
            <span className="material-symbols-outlined" style={{ fontSize: 18 }}>
              add
            </span>
            <span>Add Beat Card</span>
          </button>
        </div>

        <div className="kf-act-columns">
          {ACTS.map((actName) => {
            const actBeats = beats.filter((b) => b.act === actName);
            return (
              <div key={actName} className="kf-act-column">
                <div className="kf-act-header">
                  <span className="kf-act-title">{actName}</span>
                  <span className="kf-act-count">{actBeats.length}</span>
                </div>

                {actBeats.map((beat) => (
                  <article
                    key={beat.id}
                    className="kf-beat-card kf-card-hover"
                  >
                    <div className="kf-beat-card-top">
                      <span>
                        SCENE {String(beat.sceneNumber).padStart(2, "0")} •{" "}
                        {beat.pages}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteBeat(beat.id)}
                        className="kf-delete-icon-btn"
                        title="Remove Beat"
                      >
                        <span
                          className="material-symbols-outlined"
                          style={{ fontSize: 15 }}
                        >
                          close
                        </span>
                      </button>
                    </div>

                    {beat.tag && <span className="kf-beat-tag">{beat.tag}</span>}

                    <div className="kf-beat-slug">{beat.slugline}</div>
                    <p className="kf-beat-synopsis">{beat.synopsis}</p>

                    <div className="kf-beat-actions">
                      <span
                        style={{
                          fontFamily: "var(--font-script)",
                          fontSize: "10px",
                          color: "var(--ink-muted)",
                        }}
                      >
                        {(beat.characters || []).join(", ") || "UNASSIGNED"}
                      </span>

                      <button
                        type="button"
                        disabled={draftingId === beat.id}
                        onClick={() => handleDraftIntoScript(beat)}
                        className="kf-mini-btn primary kf-btn-transition"
                      >
                        {draftingId === beat.id
                          ? "Drafting..."
                          : "Draft Scene"}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            );
          })}
        </div>

        {showModal && (
          <div
            className="kf-modal-backdrop"
            onClick={() => setShowModal(false)}
          >
            <div
              className="kf-modal-card kf-popover-enter"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 style={{ margin: "0 0 16px", fontSize: "18px" }}>
                New Story Beat Card
              </h2>
              <form onSubmit={handleAddBeat}>
                <div className="kf-field-group">
                  <label>Act Column</label>
                  <select
                    className="kf-select"
                    value={newBeat.act}
                    onChange={(e) =>
                      setNewBeat({ ...newBeat, act: e.target.value })
                    }
                  >
                    {ACTS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="kf-field-group">
                  <label>Scene Heading (Slugline)</label>
                  <input
                    className="kf-input"
                    required
                    value={newBeat.slugline}
                    onChange={(e) =>
                      setNewBeat({ ...newBeat, slugline: e.target.value })
                    }
                  />
                </div>

                <div className="kf-field-group">
                  <label>Dramatic Milestone Tag (Optional)</label>
                  <input
                    className="kf-input"
                    placeholder="e.g., Inciting Incident, Midpoint, Climax"
                    value={newBeat.tag}
                    onChange={(e) =>
                      setNewBeat({ ...newBeat, tag: e.target.value })
                    }
                  />
                </div>

                <div className="kf-field-group">
                  <label>Beat Synopsis</label>
                  <textarea
                    className="kf-textarea"
                    rows={3}
                    required
                    placeholder="What shifts emotionally or plot-wise in this scene?"
                    value={newBeat.synopsis}
                    onChange={(e) =>
                      setNewBeat({ ...newBeat, synopsis: e.target.value })
                    }
                  />
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "flex-end",
                    gap: 10,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setShowModal(false)}
                    className="kf-btn-outline"
                  >
                    Cancel
                  </button>
                  <button type="submit" className="kf-btn-amber">
                    Add to Board
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </StudioShell>
  );
}
