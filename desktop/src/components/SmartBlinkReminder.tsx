import { useEffect, useRef, useState } from "react";
import { notify } from "../lib/notify";
import { reminderPlan, sentTimes, type BlinkStats, type Checkpoint } from "../lib/blinkReminder";

type Props = {
  enabled: boolean;
  celebrate: boolean;
  onToggle: (enabled: boolean) => void;
  live: boolean;
  active: boolean;
  desktop: boolean;
  calibrating: boolean;
  stats: BlinkStats;
  sampledAt: number;
  fps: number;
};

export const blinkKey = "eyeguard-smart-blink";
const timesKey = blinkKey + "-times";
export const recoveryKey = blinkKey + "-recovery";

function loadTimes() {
  try {
    const saved = localStorage.getItem(timesKey);
    return sentTimes(saved ? JSON.parse(saved) : [Number(localStorage.getItem(blinkKey + "-last"))], Date.now());
  } catch {
    return [];
  }
}

export default function SmartBlinkReminder({
  enabled, celebrate, onToggle, live, active, desktop, calibrating, stats, sampledAt, fps,
}: Props) {
  const [sent, setSent] = useState(loadTimes);
  const [last, setLast] = useState<Checkpoint | null>(null);
  const [notice, setNotice] = useState("");
  const sending = useRef(false);
  const latest = useRef<{ kind: string; sampledAt: number } | null>(null);
  const pause = !live ? "Start the camera to monitor blinks."
    : calibrating ? "Paused during calibration."
    : !active ? "Paused while idle."
    : fps < 10 || !stats.reliable ? "Waiting for clear, steady eye tracking."
    : "";
  const plan = reminderPlan(stats, last, sent, Date.now(), celebrate);

  useEffect(() => {
    // Short dropouts pause the response clock. A fresh window starts a new comparison.
    if (!enabled || !live || stats.seconds < 300) {
      setLast(null);
      return;
    }
    if (pause || performance.now() - sampledAt >= 750) return;
    const { message, next } = plan;
    if (!next) return;
    if (!message) {
      setLast(next);
      return;
    }
    latest.current = { kind: message.blink.kind, sampledAt };
    const valid = () => latest.current?.kind === message.blink.kind &&
      performance.now() - latest.current.sampledAt < 750;
    if (!sending.current) {
      sending.current = true;
      void notify(message, valid, desktop, () => {
        const now = Date.now();
        const times = sentTimes([...sent, now], now);
        setSent(times);
        setLast(next);
        try {
          localStorage.setItem(timesKey, JSON.stringify(times));
        } catch { /* The in-memory notification limit still applies. */ }
      }).then(setNotice).finally(() => { sending.current = false; });
    }
    return () => { latest.current = null; };
  }, [enabled, live, stats.seconds, pause, sampledAt, plan, desktop, sent]);

  return (
    <div>
      <label className="reminder-toggle">
        <input type="checkbox" checked={enabled} onChange={e => onToggle(e.target.checked)} />
        Smart blink reminders
      </label>
      {enabled && live && (
        <div className="reminder-feedback">
          {pause || plan.trend || (stats.average !== null && last && plan.status)}
          {notice && <p role="status">{notice}</p>}
        </div>
      )}
    </div>
  );
}
