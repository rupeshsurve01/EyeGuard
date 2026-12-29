import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { PrivacyGate } from "./components/Privacy";
import "./index.css";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ReminderOverlay } from "./components/ReminderOverlay";

const overlay = isTauri() && getCurrentWindow().label === "nudge";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {!overlay && <PrivacyGate><App /></PrivacyGate>}
    <ReminderOverlay desktop={overlay} />
  </React.StrictMode>,
);
