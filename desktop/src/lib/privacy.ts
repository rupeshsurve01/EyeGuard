import { retentionOptions, type Retention } from "./blinkHistory.ts";

export type PrivacyChoices = { camera: boolean; retention: Retention; startupCamera?: string };
export const privacyKey = "eyeguard-privacy-v1";
export const clearedKey = "eyeguard-history-cleared-at";

export function readSetting(key: string) {
  try { return localStorage.getItem(key); }
  catch { return null; }
}

export function saveSetting(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function loadChoices(): PrivacyChoices | null {
  try {
    const saved = JSON.parse(readSetting(privacyKey) ?? "null");
    if (typeof saved?.camera === "boolean" && retentionOptions.includes(saved.retention)) {
      const choices: PrivacyChoices = { camera: saved.camera, retention: saved.retention };
      if (choices.camera && typeof saved.startupCamera === "string" && saved.startupCamera.trim()) {
        choices.startupCamera = saved.startupCamera;
      }
      return choices;
    }
  } catch { /* Ask again when a choice cannot be verified. */ }
  return null;
}

export function saveChoices(choices: PrivacyChoices) {
  const safe = choices.camera ? choices : { ...choices, startupCamera: undefined };
  if (saveSetting(privacyKey, JSON.stringify(safe))) return true;
  // Avoid leaving an older opt-in behind if a write fails due to quota.
  saveSetting(privacyKey, null);
  return false;
}
