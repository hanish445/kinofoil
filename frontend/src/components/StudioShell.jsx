import React, { useEffect } from "react";
import { NavLink, Link, useParams } from "react-router-dom";
import {
  getAiConfig,
  getLastActiveScriptId,
  applyVisualSettings,
} from "../api/client";
import "./StudioShell.css";

export default function StudioShell({ children, scriptId }) {
  const params = useParams();
  const currentId = params.id || scriptId || getLastActiveScriptId();
  const aiConfig = getAiConfig();

  useEffect(() => {
    applyVisualSettings(aiConfig);
  }, [aiConfig]);

  const workspaceLinks = [
    { to: "/library", icon: "folder_open", label: "Project Scripts" },
    {
      to: currentId ? `/editor/${currentId}` : "/library",
      icon: "edit_note",
      label: "Screenplay Editor",
    },
    {
      to: currentId ? `/beats/${currentId}` : "/library",
      icon: "dashboard_customize",
      label: "Beat Board",
    },
    {
      to: currentId ? `/breakdown/${currentId}` : "/library",
      icon: "rule",
      label: "Breakdown & Cast",
    },
    {
      to: "/settings",
      icon: "tune",
      label: "Settings",
    },
  ];

  return (
    <div className="kf-shell">
      <aside className="kf-sidebar">
        <div>
          <Link to="/" className="kf-brand">
            <div className="kf-brand-mark">K</div>
            <span className="kf-brand-title">Kinofoil</span>
          </Link>

          <nav className="kf-nav-list">
            {workspaceLinks.map((item) => (
              <NavLink
                key={item.label}
                to={item.to}
                className={({ isActive }) =>
                  isActive &&
                  !(item.to === "/library" && item.label !== "Project Scripts")
                    ? "kf-nav-link active"
                    : "kf-nav-link"
                }
              >
                <span className="material-symbols-outlined">{item.icon}</span>
                <span>{item.label}</span>
              </NavLink>
            ))}
          </nav>
        </div>
      </aside>

      <div className="kf-shell-main">
        <main className="kf-content-area">{children}</main>
      </div>
    </div>
  );
}