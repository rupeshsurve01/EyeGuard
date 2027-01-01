import { useEffect, useRef, useState } from "react";
import { usePrivacy } from "../components/Privacy";
import Icon from "../components/Icon";
import CameraPreview from "../components/CameraPreview";
import { useActivityMonitor } from "../hooks/useActivityMonitor";
import { elapsed, type Reminder } from "../config/reminders";
import { notify } from "../lib/notify";

type DashboardProps = {
  onNavigate: (page: "Reminders" | "Settings") => void;
  cameraPanel: HTMLDivElement | null;
  notificationsEnabled: boolean;
  activity: ReturnType<typeof useActivityMonitor>;
  reminders: Reminder[];
};

function Dashboard({ onNavigate, cameraPanel, activity, reminders, notificationsEnabled }: DashboardProps) {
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

  const upcoming = reminders.filter(r => notificationsEnabled && r.enabled).map(r => ({
    ...r, wait: secondsUntilNext(r, elapsed(r, activity)),
  })).sort((a, b) => a.wait - b.wait);
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Dashboard</h1>
          <p>{new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(new Date())}</p>
        </div>
        <button type="button" onClick={testNotification} disabled={testing} className="secondary">
          <Icon name="Reminders" size={16}/> {testing ? "Testing…" : "Test notification"}
        </button>
      </header>
      {testing && notice && <p className="notice" role="status">{notice}</p>}
      {choices.camera ? <CameraPreview panel={cameraPanel} isActive={isActive} reportFace={activity.reportFace}
        notificationsEnabled={notificationsEnabled} /> : (
        <section className="camera-opt-out">
          <h2>Camera features are off</h2>
          <p>{notificationsEnabled ? "Timed reminders work without the camera." : "Desktop notifications are also off."}</p>
          <button className="secondary" onClick={() => onNavigate("Settings")}>Manage camera access</button>
        </section>
      )}
      <div className="session-grid">
        <section className="surface">
          <h2>Screen activity <span className="state" data-active={isActive}>{activity.mode === "viewing" ? "Viewing" : isActive ? "Active" : "Idle"}</span></h2>
          <div className="times">
            <div><span>Active time</span><strong>{formatDuration(activeSeconds)}</strong></div>
            <div><span>Continuous session</span><strong>{formatDuration(sessionSeconds)}</strong></div>
          </div>
          {activity.mode !== "active" && <p className="hint">{isActive
            ? "Face detected. Timers are running."
            : "Timers resume with activity or face detection."}</p>}
        </section>
        <section className="surface">
          <h2>Upcoming reminders<button className="text-link" onClick={() => onNavigate("Reminders")}>Manage <Icon name="next" size={13}/></button></h2>
          {!notificationsEnabled ? <button className="text-link mt-4" onClick={() => onNavigate("Settings")}>Enable notifications in Settings</button>
            : upcoming.length === 0 && <p className="hint">No timed reminders are on.</p>}
          {upcoming.map(r => <div key={r.id} className="upcoming">
            <span>{r.title}</span><strong>{isActive ? "In " : "Paused · "}{formatDuration(r.wait)}</strong>
          </div>)}
        </section>
      </div>
    </>
  );
}
export default Dashboard;
