import React, { useEffect, useState } from "react";
import { NavLink, Link, useParams } from "react-router-dom";
import {
  getAiConfig,
  getLastActiveScriptId,
  applyVisualSettings,
  fetchScripts,
} from "../api/client";
import "./StudioShell.css";

export default function StudioShell({ children, scriptId }) {
  const params = useParams();
  const currentId = params.id || scriptId || getLastActiveScriptId();
  const [projects, setProjects] = useState([]);
  const aiConfig = getAiConfig();

  useEffect(() => {
    applyVisualSettings(aiConfig);
  }, [aiConfig]);

  useEffect(() => {
    let active = true;
    fetchScripts().then((items) => {
      if (active) setProjects(items);
    });
    return () => { active = false; };
  }, []);

  const projectId = projects.some((project) => project.id === currentId)
    ? currentId
    : projects.find((project) => project.id === getLastActiveScriptId())?.id || projects[0]?.id;

  const workspaceLinks = [
    { to: "/library", icon: "folder_open", label: "Project Scripts" },
    ...(projects.length ? [{
      to: projectId ? `/editor/${projectId}` : "/library",
      icon: "edit_note",
      label: "Screenplay Editor",
    },
    {
      to: projectId ? `/beats/${projectId}` : "/library",
      icon: "dashboard_customize",
      label: "Beat Board",
    },
    {
      to: projectId ? `/breakdown/${projectId}` : "/library",
      icon: "rule",
      label: "Breakdown & Cast",
    }] : []),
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
                style={{ animationDelay: `${workspaceLinks.indexOf(item) * 45}ms` }}
                className={({ isActive }) =>
                  isActive &&
                  !(item.to === "/library" && item.label !== "Project Scripts")
                    ? "kf-nav-link active kf-nav-enter"
                    : "kf-nav-link kf-nav-enter"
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
