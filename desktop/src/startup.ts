import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { loadChoices } from "./lib/privacy";

export type StartupMode = "off" | "window" | "tray";

// Resolve once per process, before mounting React. The overlay never owns the camera.
const main = isTauri() && getCurrentWindow().label === "main";
const initial = main ? loadChoices() : null;
export const backgroundLaunch = main && initial
  ? invoke<boolean>("background_launch").catch(() => false)
  : Promise.resolve(false);

let pending = initial?.startupCamera;
export function takeStartupCamera() {
  const id = pending;
  pending = undefined;
  return id && loadChoices()?.startupCamera === id ? id : undefined;
}
