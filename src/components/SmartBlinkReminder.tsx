import { useEffect, useRef, useState } from "react";
import { notify } from "../lib/notify";
import { reminderPlan, type BlinkWindow } from "../lib/blinkReminder";

type Props = {
  live: boolean;
  active: boolean;
  desktop: boolean;
  calibrating: boolean;
  stats: ReturnType<BlinkWindow["snapshot"]>;
  sampledAt: number;
  fps: number;
};

const key = "eyeguard-smart-blink";
const title = "A moment for your eyes";

function clock(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

export default function SmartBlinkReminder({ live, active, desktop, calibrating, stats, sampledAt, fps }: Props) {
  const [enabled, setEnabled] = useState(() => localStorage.getItem(key) !== "false");
  const [notice, setNotice] = useState("");
  const [last, setLast] = useState(() => Number(localStorage.getItem(key + "-last")) || 0);
  const latest = useRef(0);
  const pause = !live ? "Start the camera to monitor blinks."
    : calibrating ? "Paused during calibration."
    : !active ? "Paused while idle."
    : fps < 10 || !stats.reliable ? "Waiting for clear, steady eye tracking."
    : "";
  const average = pause ? null : stats.average;
  const plan = reminderPlan(average, last, Date.now());

  useEffect(() => {
    latest.current = enabled && average !== null && average < 10 ? sampledAt : 0;
    const valid = () => latest.current > 0 && !document.hidden &&
      performance.now() - latest.current < 750;
    const now = Date.now();
    const due = reminderPlan(average, Number(localStorage.getItem(key + "-last")), now);
    if (valid() && due && due.remaining === 0) {
      const indexKey = key + "-message-" + due.minutes;
      const index = Number(localStorage.getItem(indexKey)) || 0;
      const description = due.messages[index % due.messages.length];
      localStorage.setItem(indexKey, String(index + 1));
      localStorage.setItem(key + "-last", String(now));
      setLast(now);
      void notify({ title, description }, valid, desktop).then(setNotice);
    }
    return () => { latest.current = 0; };
  }, [average, desktop, enabled, sampledAt]);

  const status = pause || (average === null
    ? "Collecting reliable tracking time " + clock(stats.seconds) + " / 5:00"
    : !enabled ? "Smart reminders are off."
    : !plan ? "No blink reminder needed."
    : plan.remaining > 0 ? "Next reminder in " + clock(Math.ceil(plan.remaining / 1000)) + " if this rate continues."
    : "Blink reminder due.");

  return (
    <section className="mb-4 rounded-xl border border-slate-700 bg-slate-950/50 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 font-semibold">
          <input type="checkbox" checked={enabled} className="accent-blue-500"
            onChange={e => {
              setEnabled(e.target.checked);
              localStorage.setItem(key, String(e.target.checked));
            }} />
          Smart blink reminders
        </label>
        <span className="text-slate-300">5-minute average
          <strong className="ml-2 text-teal-300">{average?.toFixed(1) ?? "—"} blinks/min</strong>
        </span>
      </div>
      <p className="mt-2 text-slate-300">{status}</p>
      {live && stats.seconds < 300 && <progress aria-label="Reliable tracking time"
        className="mt-2 h-1 w-full accent-teal-400" value={stats.seconds} max={300} />}
      <p className="mt-2 text-xs text-slate-400">
        Below 5 blinks/min, reminders are at least 15 minutes apart. From 5 to under 10, they are 30 minutes apart.
        At 10 or above, reminders stop. Tracking gaps over 5 seconds restart the average.
        {!desktop && " Reminders appear inside EyeGuard only."}
      </p>
      <button type="button" onClick={() => void notify({
        title, description: "Relax your gaze and blink naturally.",
      }, () => true, desktop).then(setNotice)}
        className="mt-3 rounded-lg bg-slate-700 px-3 py-2 hover:bg-slate-600">
        Preview gentle reminder
      </button>
      <p role="status" className="mt-1 text-xs text-slate-300">{notice}</p>
    </section>
  );
}
