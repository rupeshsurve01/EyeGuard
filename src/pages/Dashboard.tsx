import CameraPreview from "../components/CameraPreview";
import { useActivityMonitor } from "../hooks/useActivityMonitor";
import { elapsed, type Reminder } from "../config/reminders";

type DashboardProps = {
  cameraPanel: HTMLDivElement | null;
  notificationsEnabled: boolean;
  activity: ReturnType<typeof useActivityMonitor>;
  reminders: Reminder[];
};

function Dashboard({ cameraPanel, activity, reminders, notificationsEnabled }: DashboardProps) {
  const { isActive, activeSeconds, sessionSeconds } = activity;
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
        <h1>Eye monitor</h1>
        <p role="status">
          {activity.mode === "viewing"
            ? "Passive viewing · Face detected. Session timers are running."
            : activity.mode === "idle"
              ? "Idle · Timers resume with keyboard or mouse input, or when the camera detects a face."
              : "A live view of your blink activity."}
        </p>
      </div>
      <CameraPreview panel={cameraPanel} isActive={isActive} reportFace={activity.reportFace}
        notificationsEnabled={notificationsEnabled} />
      <section className="schedule"><h2>Session activity</h2><div><span>Active time</span><strong>{formatDuration(activeSeconds)}</strong></div>
        <div><span>Continuous session</span><strong>{formatDuration(sessionSeconds)}</strong></div>
        {reminders.filter(r => r.enabled).map(r => <div key={r.id}><span className="min-w-0 break-all">{r.title}</span>
          <strong>In {formatDuration(secondsUntilNext(r, elapsed(r, activity)))}</strong></div>)}
      </section>
    </div>
  );
}
export default Dashboard;
