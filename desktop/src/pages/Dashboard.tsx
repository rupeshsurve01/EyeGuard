import { useEffect, useRef, useState } from "react";
import { usePrivacy } from "../components/Privacy";
import CameraPreview from "../components/CameraPreview";
import { useActivityMonitor } from "../hooks/useActivityMonitor";
import { elapsed, type Reminder } from "../config/reminders";
import { notify } from "../lib/notify";

type DashboardProps = {
  onPrivacy: () => void;
  cameraPanel: HTMLDivElement | null;
  notificationsEnabled: boolean;
  activity: ReturnType<typeof useActivityMonitor>;
  reminders: Reminder[];
};

function Dashboard({ onPrivacy, cameraPanel, activity, reminders, notificationsEnabled }: DashboardProps) {
  const { choices } = usePrivacy();
  const { isActive, activeSeconds, sessionSeconds } = activity;
  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState("");
  const testTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(testTimer.current), []);

  function testNotification() {
    if (testTimer.current !== undefined) return;
    setNotice("");
    setTesting(true);
    testTimer.current = window.setTimeout(() => {
      testTimer.current = undefined;
      setTesting(false);
    }, 5000);
    void notify({
      title: "A little blink break?",
      description: notificationsEnabled
        ? "Look away for a moment and blink gently."
        : "Desktop alerts are off. In-app preview only.",
      blink: { kind: "first", label: "Test" },
    }, () => true, notificationsEnabled).then(setNotice);
  }

  const secondsUntilNext = (reminder: Reminder, elapsedSeconds: number) => {
    const intervalSeconds = reminder.interval * 60;
    return Math.ceil(intervalSeconds - (elapsedSeconds % intervalSeconds));
  };

  const formatDuration = (seconds: number) => {
    const totalSeconds = Math.floor(seconds);

    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const remainingSeconds = totalSeconds % 60;

    if (hours > 0) {
      return `${hours}h ${minutes}m`;
    }

    if (minutes > 0) {
      return `${minutes}m ${remainingSeconds}s`;
    }

    return `${remainingSeconds}s`;
  };

  return (
    <div className="space-y-5">
      <div className="page-intro">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1>Eye monitor</h1>
          <button type="button" onClick={testNotification} disabled={testing}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-medium text-teal-300 hover:bg-slate-950 disabled:opacity-60">
            <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 9a6 6 0 0 0-12 0c0 5-2 6-2 8h16c0-2-2-3-2-8M10 20a2.5 2.5 0 0 0 4 0" />
            </svg>
            Test notification
          </button>
        </div>
        {testing && notice && <p role="status" className="text-sm">{notice}</p>}
        <p role="status">
          {!choices.camera ? "Timed reminders are available without camera access." : activity.mode === "viewing"
            ? "Passive viewing · Face detected. Session timers are running."
            : activity.mode === "idle"
              ? "Idle · Timers resume with keyboard or mouse input, or when the camera detects a face."
              : "A live view of your blink activity."}
        </p>
      </div>
      {choices.camera ? <CameraPreview panel={cameraPanel} isActive={isActive} reportFace={activity.reportFace}
        notificationsEnabled={notificationsEnabled} /> : (
        <section className="monitor rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <h2 className="text-lg font-semibold">Camera features are off</h2>
          <button className="mt-2 text-sm text-teal-300 underline" onClick={onPrivacy}>Manage camera access in Settings</button>
        </section>
      )}
      <section className="schedule"><h2>Session activity</h2><div><span>Active time</span><strong>{formatDuration(activeSeconds)}</strong></div>
        <div><span>Continuous session</span><strong>{formatDuration(sessionSeconds)}</strong></div>
        {reminders.filter(r => r.enabled).map(r => <div key={r.id}><span className="min-w-0 break-all">{r.title}</span>
          <strong>In {formatDuration(secondsUntilNext(r, elapsed(r, activity)))}</strong></div>)}
      </section>
    </div>
  );
}
export default Dashboard;
