import { useEffect, useState } from "react";
import { PhysicalPosition } from "@tauri-apps/api/dpi";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { Nudge } from "../lib/notify";
import "./ReminderOverlay.css";

export function ReminderOverlay({ desktop }: { desktop: boolean }) {
  const [queue, setQueue] = useState<Nudge[]>([]);
  const [visible, setVisible] = useState(false);
  const next = queue[0];

  useEffect(() => {
    const add = (item: Nudge) => setQueue(items => [...items, item]);
    if (desktop) {
      const listener = getCurrentWebviewWindow().listen<Nudge>("gentle-reminder", e => add(e.payload));
      return () => { void listener.then(stop => stop()); };
    }
    const receive = (e: Event) => add((e as CustomEvent<Nudge>).detail);
    window.addEventListener("gentle-reminder", receive);
    return () => window.removeEventListener("gentle-reminder", receive);
  }, [desktop]);

  useEffect(() => {
    if (!next) return;
    let cancelled = false;
    let timeout: number;
    const panel = desktop ? getCurrentWebviewWindow() : null;
    async function display(item: Nudge) {
      if (panel && item.position) {
        await panel.setIgnoreCursorEvents(true);
        await panel.setPosition(new PhysicalPosition(item.position.x, item.position.y));
        if (cancelled) return;
        await panel.show();
      }
      if (cancelled) return;
      setVisible(true);
      timeout = window.setTimeout(() => {
        setVisible(false);
        setQueue(items => items.slice(1));
      }, 5000);
    }
    void display(next).catch(error => {
      console.error("Could not display reminder", error);
      if (!cancelled) setQueue(items => items.slice(1));
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      if (panel) void panel.hide();
    };
  }, [desktop, next]);

  if (!visible || !next) return null;
  if (next.blink) {
    return (
      <aside className={"blink-card" + (desktop ? " floating" : "")} data-kind={next.blink.kind} role="status">
        <div className="blink-heading">
          <img src="/blinksentry-light.png" alt="" width="20" height="20" />
          BlinkSentry
          <span>{next.blink.label}</span>
        </div>
        <strong>{next.title}</strong>
        <p>{next.description}</p>
      </aside>
    );
  }
  return (
    <aside className={"gentle-card" + (desktop ? " floating" : "")} role="status">
      <img className="gentle-symbol" src="/blinksentry-light.png" alt="" width="46" height="46" />
      <div>
        <small>BlinkSentry</small>
        <strong>{next.title}</strong>
        <p>{next.description}</p>
      </div>
    </aside>
  );
}
