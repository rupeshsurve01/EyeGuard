import React from "react";
import ReactDOM from "react-dom/client";
import "./appearance";
import App from "./App";
import { PrivacyGate } from "./components/Privacy";
import "./index.css";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ReminderOverlay } from "./components/ReminderOverlay";

const overlay = isTauri() && getCurrentWindow().label === "nudge";
document.documentElement.toggleAttribute("data-overlay", overlay);

function DesktopReady() {
  React.useEffect(() => {
    // Show the native window only once React has committed the themed UI.
    // A hidden webview can suspend requestAnimationFrame.
    const timer = window.setTimeout(() => void getCurrentWindow().show(), 0);
    return () => window.clearTimeout(timer);
  }, []);
  return null;
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {!overlay && <PrivacyGate><App /></PrivacyGate>}
    <ReminderOverlay desktop={overlay} />
    {isTauri() && !overlay && <DesktopReady />}
  </React.StrictMode>,
);
