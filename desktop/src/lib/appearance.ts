import { readSetting, saveSetting } from "./privacy.ts";

export type Appearance = "system" | "light" | "dark";
const key = "blinksentry-appearance";

function loadAppearance(): Appearance {
  const value = readSetting(key);
  return value === "light" || value === "dark" ? value : "system";
}

// One controller per webview. Only the appearance picker needs to re-render.
export function createAppearance(host: Window) {
  const system = host.matchMedia("(prefers-color-scheme: dark)");
  const listeners = new Set<() => void>();
  let state = { mode: loadAppearance(), temporary: false };

  function apply() {
    const theme = state.mode === "system" ? (system.matches ? "dark" : "light") : state.mode;
    host.document.documentElement.dataset.theme = theme;
  }

  function update(mode: Appearance, temporary: boolean) {
    state = { mode, temporary };
    apply();
    listeners.forEach(notify => notify());
  }

  function sync(event: StorageEvent) {
    if (event.key === key || event.key === null) update(loadAppearance(), false);
  }

  apply();
  system.addEventListener("change", apply);
  host.addEventListener("storage", sync);
  return {
    snapshot: () => state,
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    select(mode: Appearance) {
      update(mode, !saveSetting(key, mode));
    },
    dispose() {
      system.removeEventListener("change", apply);
      host.removeEventListener("storage", sync);
      listeners.clear();
    },
  };
}
