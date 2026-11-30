import React from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import Homepage from "./pages/Homepage";
import ProjectLibrary from "./pages/ProjectLibrary";
import AiPrivacySettings from "./pages/AiPrivacySettings";
import ScreenplayEditor from "./pages/ScreenplayEditor";
import BeatBoard from "./pages/BeatBoard";
import BreakdownView from "./pages/BreakdownView";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Homepage />} />
        <Route path="/library" element={<ProjectLibrary />} />
        <Route path="/settings" element={<AiPrivacySettings />} />
        <Route path="/editor/:id" element={<ScreenplayEditor />} />
        <Route path="/beats/:id" element={<BeatBoard />} />
        <Route path="/breakdown/:id" element={<BreakdownView />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}