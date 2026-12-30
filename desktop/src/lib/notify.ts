import { isTauri } from "@tauri-apps/api/core";
import { emitTo } from "@tauri-apps/api/event";
import { currentMonitor, primaryMonitor } from "@tauri-apps/api/window";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { BlinkKind } from "./blinkReminder";

export type Nudge = {
  title: string;
  description: string;
  blink?: { kind: BlinkKind; label: string };
  position?: { x: number; y: number };
};

export async function notify(message: Nudge, enabled: () => boolean, desktop = true, onSent?: () => void) {
  if (!enabled()) return "";
  if (desktop && isTauri()) {
    try {
      const monitor = await currentMonitor() ?? await primaryMonitor();
      if (monitor && await WebviewWindow.getByLabel("nudge")) {
        const { position, size } = monitor.workArea;
        const scale = monitor.scaleFactor;
        if (!enabled()) return "";
        await emitTo("nudge", "gentle-reminder", {
          title: message.title, description: message.description,
          blink: message.blink,
          position: {
            x: Math.round(position.x + size.width - 356 * scale),
            y: Math.round(position.y + size.height - 124 * scale),
          },
        });
        onSent?.();
        return "";
      }
    } catch (error) {
      console.warn("Using the in-app reminder", error);
    }
  }
  if (enabled()) {
    window.dispatchEvent(new CustomEvent("gentle-reminder", { detail: message }));
    onSent?.();
  }
  return desktop && isTauri() ? "Showing inside BlinkSentry. Restart the desktop app for floating reminders." : "";
}
