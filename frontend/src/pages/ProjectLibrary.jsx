import React, { useEffect, useState, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import StudioShell from "../components/StudioShell";
import { fetchScripts, createScript, deleteScript } from "../api/client";
import { extractFountainFromPdf } from "../utils/pdfImporter";
import "./ProjectLibrary.css";

const CATEGORIES = ["All Scripts", "Feature Films", "Pilots & TV", "Short Films"];

function convertFdxXmlToFountain(xmlString) {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlString, "text/xml");
    const paragraphs = Array.from(doc.querySelectorAll("Paragraph"));
    if (!paragraphs.length) return xmlString;

    return paragraphs
      .map((p) => {
        const type = p.getAttribute("Type") || "";
        const text = Array.from(p.querySelectorAll("Text"))
          .map((t) => t.textContent)
          .join("")
          .trim();
        if (!text) return "";
        if (type === "Scene Heading") return `\n${text.toUpperCase()}\n`;
        if (type === "Character") return `\n${text.toUpperCase()}`;
        if (type === "Transition") return `\n${text.toUpperCase()}\n`;
        return text;
      })
      .filter(Boolean)
      .join("\n");
  } catch {
    return xmlString;
  }
}

export default function ProjectLibrary() {
  const navigate = useNavigate();
  const fileInputRef = useRef(null);

  const [scripts, setScripts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [activeCategory, setActiveCategory] = useState("All Scripts");
  const [searchQuery, setSearchQuery] = useState("");
  const [showNewModal, setShowNewModal] = useState(false);

  const [newForm, setNewForm] = useState({
    title: "",
    format: ".fountain",
    category: "Feature Films",
    logline: "",
  });

  const loadLibrary = async () => {
    setLoading(true);
    const data = await fetchScripts();
    setScripts(data);
    setLoading(false);
  };

  useEffect(() => {
    loadLibrary();
  }, []);

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    if (!newForm.title.trim()) return;

    const created = await createScript({
      title: newForm.title.trim(),
      format: newForm.format,
      category: newForm.category,
      logline: newForm.logline.trim(),
      content: "",
    });

    setShowNewModal(false);
    setNewForm({
      title: "",
      format: ".fountain",
      category: "Feature Films",
      logline: "",
    });
    navigate(`/editor/${created.id}`);
  };

  const handleFileImport = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImporting(true);
    try {
      const lower = file.name.toLowerCase();
      const isPdf = lower.endsWith(".pdf");
      const isFdx = lower.endsWith(".fdx");
      const cleanTitle = file.name.replace(/\.(fountain|fdx|pdf|txt)$/i, "");

      let content = "";
      let formatLabel = ".fountain";

      if (isPdf) {
        const buffer = await file.arrayBuffer();
        content = await extractFountainFromPdf(buffer);
        formatLabel = ".pdf";
      } else if (isFdx) {
        const raw = await file.text();
        content = convertFdxXmlToFountain(raw);
        formatLabel = ".fdx";
      } else {
        content = await file.text();
      }

      const created = await createScript({
        title: cleanTitle,
        format: formatLabel,
        category: "Feature Films",
        logline: `Imported from ${file.name}.`,
        content,
      });

      navigate(`/editor/${created.id}`);
    } catch (err) {
      alert(`Unable to import ${file.name}: ${err.message}`);
    } finally {
      setImporting(false);
      e.target.value = "";
    }
  };

  const handleDelete = async (id, title) => {
    if (!window.confirm(`Delete "${title}" from your local workspace?`)) return;
    await deleteScript(id);
    loadLibrary();
  };

  const filteredScripts = scripts.filter((s) => {
    const matchesCat =
      activeCategory === "All Scripts" || s.category === activeCategory;
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      !q ||
      s.title.toLowerCase().includes(q) ||
      (s.logline || "").toLowerCase().includes(q);
    return matchesCat && matchesSearch;
  });

  return (
    <StudioShell activeSlugline="Project Scripts">
      <div className="kf-library-wrap kf-page-enter">
        <div className="kf-library-header">
          <div>
            <h1 className="kf-library-title">Project Scripts</h1>
            <p style={{ color: "var(--ink-secondary)", margin: 0 }}>
              Create a blank screenplay sheet or import existing{" "}
              <code>.pdf</code>, <code>.fountain</code>, and <code>.fdx</code>{" "}
              files into your studio.
            </p>
          </div>

          <div className="kf-library-actions">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.fountain,.fdx,.txt,application/pdf"
              style={{ display: "none" }}
              onChange={handleFileImport}
            />
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="kf-btn-outline kf-btn-transition"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 18 }}>
                upload_file
              </span>
              <span>
                {importing ? "Extracting PDF..." : "Import .pdf / .fountain / .fdx"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowNewModal(true)}
              className="kf-btn-amber kf-btn-transition"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 18 }}>
                add
              </span>
              <span>New Screenplay</span>
            </button>
          </div>
        </div>

        {/* Category Tabs & Live Search */}
        <div className="kf-toolbar-bar">
          <div className="kf-filter-tabs">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`kf-filter-tab ${
                  activeCategory === cat ? "active" : ""
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="kf-search-box">
            <span
              className="material-symbols-outlined"
              style={{ fontSize: 17, color: "var(--ink-muted)" }}
            >
              search
            </span>
            <input
              type="text"
              placeholder="Search titles or loglines..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        {/* Project Cards Grid or Empty State */}
        {loading ? (
          <div style={{ color: "var(--ink-muted)", padding: "24px 0" }}>
            Loading studio manuscripts...
          </div>
        ) : filteredScripts.length === 0 ? (
          <div
            style={{
              background: "var(--bg-elevated)",
              border: "1px dashed var(--border-strong)",
              borderRadius: "var(--radius-lg)",
              padding: "48px 28px",
              textAlign: "center",
              maxWidth: "540px",
              margin: "24px auto",
            }}
          >
            <span
              className="material-symbols-outlined"
              style={{ fontSize: 34, color: "var(--amber-container)" }}
            >
              description
            </span>
            <h2 style={{ margin: "10px 0 6px", fontSize: "19px" }}>
              {scripts.length === 0
                ? "No Screenplays Yet"
                : "No Matching Screenplays"}
            </h2>
            <p style={{ color: "var(--ink-secondary)", marginBottom: "20px" }}>
              {scripts.length === 0
                ? "Create a blank sheet or import a screenplay PDF to start editing directly on the page."
                : "Try clearing your search term or switching category filters."}
            </p>
            {scripts.length === 0 ? (
              <div
                style={{
                  display: "flex",
                  justifyContent: "center",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <button
                  type="button"
                  onClick={() => setShowNewModal(true)}
                  className="kf-btn-amber kf-btn-transition"
                >
                  Create First Screenplay
                </button>
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => fileInputRef.current?.click()}
                  className="kf-btn-outline kf-btn-transition"
                >
                  Import PDF Script
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setActiveCategory("All Scripts");
                  setSearchQuery("");
                }}
                className="kf-btn-outline kf-btn-transition"
              >
                Reset Filters
              </button>
            )}
          </div>
        ) : (
          <div className="kf-projects-grid">
            {filteredScripts.map((script) => {
              const stats = script.parsed?.stats || {
                totalPages: 1,
                sceneCount: 0,
              };
              return (
                <article
                  key={script.id}
                  className="kf-project-card kf-card-hover"
                >
                  <div>
                    <div className="kf-project-card-top">
                      <span className="kf-format-badge">
                        {script.format} • {script.draftLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDelete(script.id, script.title)}
                        className="kf-delete-icon-btn"
                        title="Delete Screenplay"
                      >
                        <span
                          className="material-symbols-outlined"
                          style={{ fontSize: 17 }}
                        >
                          delete
                        </span>
                      </button>
                    </div>

                    <h2 className="kf-project-title">{script.title}</h2>
                    <p className="kf-project-logline">
                      {script.logline ||
                        "Blank screenplay sheet ready for writing."}
                    </p>
                  </div>

                  <div>
                    <div className="kf-project-stats">
                      <span>{stats.totalPages} PAGES</span>
                      <span>•</span>
                      <span>{stats.sceneCount} SCENES</span>
                      <span>•</span>
                      <span>
                        {(script.category || "Feature Films").toUpperCase()}
                      </span>
                    </div>

                    <div className="kf-project-footer">
                      <span
                        style={{ fontSize: "12px", color: "var(--ink-muted)" }}
                      >
                        {script.updatedAt}
                      </span>

                      <div className="kf-project-links">
                        <Link
                          to={`/beats/${script.id}`}
                          className="kf-mini-btn kf-btn-transition"
                        >
                          Beats
                        </Link>
                        <Link
                          to={`/editor/${script.id}`}
                          className="kf-mini-btn primary kf-btn-transition"
                        >
                          Open Editor
                        </Link>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* New Screenplay Creation Modal */}
        {showNewModal && (
          <div
            className="kf-modal-backdrop"
            onClick={() => setShowNewModal(false)}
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
                  marginBottom: "16px",
                }}
              >
                <h2 style={{ margin: 0, fontSize: "19px" }}>
                  Create New Screenplay
                </h2>
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "var(--ink-muted)",
                  }}
                >
                  <span className="material-symbols-outlined">close</span>
                </button>
              </div>

              <form onSubmit={handleCreateSubmit}>
                <div className="kf-field-group">
                  <label>Screenplay Title</label>
                  <input
                    className="kf-input"
                    type="text"
                    required
                    placeholder="e.g., The Silent Meridian"
                    value={newForm.title}
                    onChange={(e) =>
                      setNewForm({ ...newForm, title: e.target.value })
                    }
                  />
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "12px",
                  }}
                >
                  <div className="kf-field-group">
                    <label>File Format</label>
                    <select
                      className="kf-select"
                      value={newForm.format}
                      onChange={(e) =>
                        setNewForm({ ...newForm, format: e.target.value })
                      }
                    >
                      <option value=".fountain">.fountain (Plain Text)</option>
                      <option value=".fdx">.fdx (Final Draft XML)</option>
                    </select>
                  </div>

                  <div className="kf-field-group">
                    <label>Category</label>
                    <select
                      className="kf-select"
                      value={newForm.category}
                      onChange={(e) =>
                        setNewForm({ ...newForm, category: e.target.value })
                      }
                    >
                      <option value="Feature Films">Feature Films</option>
                      <option value="Pilots & TV">Pilots &amp; TV</option>
                      <option value="Short Films">Short Films</option>
                    </select>
                  </div>
                </div>

                <div className="kf-field-group">
                  <label>Logline (Optional)</label>
                  <textarea
                    className="kf-textarea"
                    rows={3}
                    placeholder="One or two sentences summarizing the central dramatic conflict..."
                    value={newForm.logline}
                    onChange={(e) =>
                      setNewForm({ ...newForm, logline: e.target.value })
                    }
                  />
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "flex-end",
                    gap: "10px",
                    marginTop: "20px",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setShowNewModal(false)}
                    className="kf-btn-outline"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="kf-btn-amber kf-btn-transition"
                  >
                    Create &amp; Open Sheet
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