import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import "./Homepage.css";

const STAGE_MODES = [
  { id: "standard", label: "Scene View" },
  { id: "revision", label: "Blue Revision" },
  { id: "dual", label: "Dual Dialogue" },
];

const WORKFLOW_STEPS = [
  {
    num: "01",
    title: "Draft or Import 1:1",
    detail: "Type in Fountain or import existing .pdf scripts with exact margin detection.",
  },
  {
    num: "02",
    title: "Shape the Three Acts",
    detail: "Arrange index cards on the Beat Board and drag-reorder scenes live.",
  },
  {
    num: "03",
    title: "Refine & Table-Read",
    detail: "Run local Ollama dialogue takes, highlight cast roles, and track revisions.",
  },
  {
    num: "04",
    title: "Export Submission PDF",
    detail: "Generate a Hollywood cover page and Courier 12pt print-ready manuscript.",
  },
];

const BENTO_FEATURES = [
  {
    span: "wide",
    depth: 1,
    icon: "edit_document",
    title: "Direct On-Sheet Manuscript Editor",
    desc: "Write directly onto an archival 8.5\" US Letter sheet with instant Tab/Enter element cycling, smart character and slugline autocomplete, and non-printing [[notes]].",
    pills: ["Slugline", "Action", "Character", "Dialogue", "[[Note]]"],
  },
  {
    span: "wide",
    depth: 2,
    icon: "picture_as_pdf",
    title: "1:1 Coordinate PDF Importer",
    desc: "Calibrates exact X/Y point margins from any screenplay PDF to reconstruct wrapped action paragraphs, cues, and parentheticals without altering a single word.",
    pills: ["1.5\" Margin Calibrated", "Exact Line Rejoin", ".fountain Save"],
  },
  {
    span: "standard",
    depth: 1,
    icon: "psychology",
    title: "Scene-Aware AI Assistant",
    desc: "Generate context-grounded dialogue alternatives, draft scenes from prompts, or translate storyboard frames into action offline.",
  },
  {
    span: "standard",
    depth: 2,
    icon: "dashboard_customize",
    title: "Beat Board & Cast Stripboard",
    desc: "Map three-act cards, drag scenes to reorder your script, and inspect automated INT/EXT and cast breakdowns.",
  },
  {
    span: "standard",
    depth: 3,
    icon: "history_edu",
    title: "Snapshots & Colored Drafts",
    desc: "Save named draft checkpoints and track Blue, Pink, Yellow, or Green revisions with automatic margin asterisks.",
  },
];

const FOUNTAIN_SHORTCUTS = [
  { key: "Tab", action: "Cycle Element Type" },
  { key: "Enter", action: "Smart Next Block" },
  { key: "[[ Note ]]", action: "Non-Printing Script Note" },
  { key: "CHAR^", action: "Side-by-Side Dual Dialogue" },
  { key: "Ctrl + F", action: "Find, Replace & Rename Cast" },
];

export default function Homepage() {
  const containerRef = useRef(null);
  const stageRef = useRef(null);
  const workflowRef = useRef(null);
  const featuresRef = useRef(null);
  const [stageMode, setStageMode] = useState("standard");

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReducedMotion) return;

    let rafId = null;
    let targetScrollY = window.scrollY || 0;
    let currentScrollY = targetScrollY;
    let targetPx = 0;
    let targetPy = 0;
    let currentPx = 0;
    let currentPy = 0;

    const updateMotionScale = () => {
      const stageEl = stageRef.current;
      if (!stageEl) return;
      const rect = stageEl.getBoundingClientRect();
      const pointerScale = Math.max(0, Math.min(1, (rect.width - 360) / 240));
      el.style.setProperty("--pointer-scale", pointerScale.toFixed(3));
    };

    updateMotionScale();

    const onScroll = () => {
      targetScrollY = window.scrollY || 0;
    };

    const onPointerMove = (e) => {
      const stageEl = stageRef.current;
      if (!stageEl) return;

      const rect = stageEl.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const normX = (e.clientX - centerX) / Math.max(220, rect.width * 0.75);
      const normY = (e.clientY - centerY) / Math.max(220, rect.height * 0.75);

      targetPx = Math.max(-1, Math.min(1, normX));
      targetPy = Math.max(-1, Math.min(1, normY));
      updateMotionScale();
    };

    const onPointerLeave = () => {
      targetPx = 0;
      targetPy = 0;
    };

    // Clamp at 0 once settled into view so cards never float upward and leave dead space below
    const computeSectionEntrance = (sectionEl) => {
      if (!sectionEl) return 0;
      const rect = sectionEl.getBoundingClientRect();
      const vh = window.innerHeight || 800;
      const centerOffset = rect.top + rect.height / 2 - vh * 0.58;
      return Math.max(0, Math.min(1, centerOffset / vh));
    };

    const tick = () => {
      currentScrollY += (targetScrollY - currentScrollY) * 0.14;
      currentPx += (targetPx - currentPx) * 0.09;
      currentPy += (targetPy - currentPy) * 0.09;

      const wfProgress = computeSectionEntrance(workflowRef.current);
      const featProgress = computeSectionEntrance(featuresRef.current);

      el.style.setProperty("--scroll-y", `${currentScrollY.toFixed(2)}px`);
      el.style.setProperty("--px", currentPx.toFixed(4));
      el.style.setProperty("--py", currentPy.toFixed(4));
      el.style.setProperty("--wf-progress", wfProgress.toFixed(4));
      el.style.setProperty("--feat-progress", featProgress.toFixed(4));

      rafId = requestAnimationFrame(tick);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", updateMotionScale, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave);
    rafId = requestAnimationFrame(tick);

    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", updateMotionScale);
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerleave", onPointerLeave);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div ref={containerRef} className="kf-home kf-page-enter">
      {/* Viewport-Pinned Parallax Drafting Grid (Never inflates page scroll height) */}
      <div className="kf-home-backdrop" aria-hidden="true" />

      {/* Clean Minimal Header */}
      <header className="kf-home-nav">
        <Link to="/" className="kf-brand">
          <div className="kf-brand-mark">K</div>
          <span className="kf-brand-title">Kinofoil</span>
        </Link>

        <div className="kf-home-nav-actions">
          <Link to="/settings" className="kf-btn-outline kf-btn-transition">
            Settings
          </Link>
          <Link to="/library" className="kf-btn-amber kf-btn-transition">
            <span>Open Studio</span>
            <span className="material-symbols-outlined" style={{ fontSize: 17 }}>
              arrow_forward
            </span>
          </Link>
        </div>
      </header>

      {/* Hero Section */}
      <section className="kf-home-hero">
        <div className="kf-hero-copy">
          <h1 className="kf-hero-title">
            Write cinema <span className="kf-title-accent">directly</span> on
            the page.
          </h1>

          <p className="kf-hero-sub">
            Kinofoil pairs an archival Fountain manuscript editor and 1:1 PDF
            importer with local Ollama writing tools, three-act beat boards, and
            submission-grade PDF formatting.
          </p>

          <div className="kf-hero-actions">
            <Link to="/library" className="kf-btn-amber kf-btn-transition">
              <span className="material-symbols-outlined" style={{ fontSize: 18 }}>
                add
              </span>
              <span>Create Your First Script</span>
            </Link>
            <Link to="/library" className="kf-btn-outline kf-btn-transition">
              <span className="material-symbols-outlined" style={{ fontSize: 17 }}>
                folder_open
              </span>
              <span>Open Project Scripts</span>
            </Link>
          </div>

          <div className="kf-hero-specs">
            <div className="kf-spec-item">
              <span className="material-symbols-outlined">lock</span>
              <span>100% Local Storage &amp; AI</span>
            </div>
            <div className="kf-spec-item">
              <span className="material-symbols-outlined">description</span>
              <span>.fountain &amp; Courier 12pt PDF</span>
            </div>
            <div className="kf-spec-item">
              <span className="material-symbols-outlined">bolt</span>
              <span>Zero Account Required</span>
            </div>
          </div>
        </div>

        {/* Multi-Depth Scroll & Pointer Parallax Screenplay Stage */}
        <div ref={stageRef} className="kf-parallax-stage">
          <div className="kf-stage-glow" aria-hidden="true" />

          {/* Foreground Top Card */}
          <div className="kf-stage-beat-card">
            <div className="kf-stage-card-tag">
              <span>BEAT 04 • ACT II-A</span>
              <span>P. 14</span>
            </div>
            <div className="kf-stage-beat-slug">INT. OBSERVATORY - NIGHT</div>
            <div className="kf-stage-beat-desc">
              Elena uncovers the altered coordinates before the relay locks.
            </div>
          </div>

          {/* Midground Archival Manuscript Sheet */}
          <div className="kf-hero-preview">
            <div className="kf-preview-topbar">
              <span className="kf-preview-file">SILENT_MERIDIAN.FOUNTAIN</span>

              <div className="kf-stage-mode-pills" role="tablist">
                {STAGE_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={stageMode === m.id}
                    onClick={() => setStageMode(m.id)}
                    className={`kf-stage-mode-btn ${
                      stageMode === m.id ? "active" : ""
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="kf-preview-body">
              <div className="kf-prev-slugline">
                INT. OBSERVATORY ARCHIVE - NIGHT
              </div>

              <p className="kf-prev-action">
                Rain streaks the curved skylight. ELENA (30s) spreads a
                weathered star chart across the drafting table.
              </p>

              {stageMode === "dual" ? (
                <div className="kf-prev-dual-grid">
                  <div>
                    <div className="kf-prev-dual-cue">ELENA</div>
                    <div className="kf-prev-dual-line">
                      Someone redrew the meridian two nights ago.
                    </div>
                  </div>
                  <div>
                    <div className="kf-prev-dual-cue">MARCUS^</div>
                    <div className="kf-prev-dual-line">
                      Don’t touch the log—the relay is still live.
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <div className="kf-prev-cue">ELENA</div>
                  <div
                    className={`kf-prev-dialogue ${
                      stageMode === "revision" ? "is-revised" : ""
                    }`}
                  >
                    {stageMode === "revision" ? (
                      <>
                        <span>
                          Someone redrew the meridian two nights ago—and left no
                          log.
                        </span>
                        <span className="kf-prev-rev-star">*</span>
                      </>
                    ) : (
                      "Every coordinate on this chart was altered forty-eight hours ago."
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Foreground Bottom Card */}
          <div className="kf-stage-ai-card">
            <div className="kf-stage-ai-header">
              <span className="material-symbols-outlined">auto_awesome</span>
              <span>SCENE-SCOPED TAKE</span>
            </div>
            <div className="kf-stage-ai-text">
              “Someone redrew the meridian two nights ago—and left no log.”
            </div>
          </div>
        </div>
      </section>

      {/* Scroll-Parallax 4-Step Studio Workflow Strip */}
      <section ref={workflowRef} className="kf-workflow-section">
        <div className="kf-workflow-grid">
          {WORKFLOW_STEPS.map((step, index) => (
            <div
              key={step.num}
              className="kf-workflow-card"
              style={{ "--step-idx": index }}
            >
              <div className="kf-workflow-num">{step.num}</div>
              <div>
                <h3 className="kf-workflow-title">{step.title}</h3>
                <p className="kf-workflow-desc">{step.detail}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Scroll-Parallax Asymmetric Bento Feature Showcase + Shortcuts Strip */}
      <section ref={featuresRef} className="kf-features-section">
        <div className="kf-section-header">
          <div>
            <span className="kf-section-kicker">STUDIO CAPABILITIES</span>
            <h2 className="kf-section-title">
              Built for writers, directors, and pre-production teams
            </h2>
          </div>
        </div>

        <div className="kf-bento-grid">
          {BENTO_FEATURES.map((f) => (
            <article
              key={f.title}
              style={{ "--card-depth": f.depth }}
              className={`kf-bento-card ${
                f.span === "wide" ? "span-wide" : "span-standard"
              }`}
            >
              <div className="kf-bento-top">
                <div className="kf-feature-icon">
                  <span className="material-symbols-outlined">{f.icon}</span>
                </div>
                <span className="kf-bento-badge">{f.badge}</span>
              </div>

              <h3 className="kf-bento-title">{f.title}</h3>
              <p className="kf-bento-desc">{f.desc}</p>

              {f.pills && (
                <div className="kf-bento-pills">
                  {f.pills.map((pill) => (
                    <span key={pill} className="kf-bento-pill">
                      {pill}
                    </span>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}