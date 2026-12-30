import { useEffect, useState } from "react";
import { readSetting, saveSetting } from "./lib/privacy";
import Dashboard from "./pages/Dashboard";
import Statistics from "./pages/Statistics";
import Reminders from "./pages/Reminders";
import Settings from "./pages/Settings";
import { useActivityMonitor } from "./hooks/useActivityMonitor";
import { loadReminders, saveReminders } from "./config/reminders";
import type { Reminder } from "./config/reminders";
import { useReminderNotifications } from "./hooks/useReminderNotifications";

function App() {
  const [activePage, setActivePage] = useState("Dashboard");
  const [cameraPanel, setCameraPanel] = useState<HTMLDivElement | null>(null);
  const activity = useActivityMonitor();

  const [reminders, setReminders] = useState<Reminder[]>(loadReminders);

  const [notificationsEnabled, setNotificationsEnabled] = useState(
    () => readSetting("eyeguard-notifications") !== "false",
  );

  useReminderNotifications(reminders, activity, notificationsEnabled);

  useEffect(() => {
    saveReminders(reminders);
  }, [reminders]);

  useEffect(() => {
    saveSetting("eyeguard-notifications", String(notificationsEnabled));
  }, [notificationsEnabled]);

  useEffect(() => {
    if (activity.sessionSeconds === 0) {
      setReminders(list => list.some(r => r.id === 1 && r.startSeconds)
        ? list.map(r => r.id === 1 ? { ...r, startSeconds: 0 } : r)
        : list);
    }
  }, [activity.sessionSeconds]);

  function saveReminder(item: Reminder) {
    setReminders(list => {
      const old = list.find(r => r.id === item.id);
      const restart = !old || old.interval !== item.interval || old.enabled !== item.enabled;
      const updated = {
        ...item,
        startSeconds: restart
          ? (item.id === 1 ? activity.sessionSeconds : activity.activeSeconds)
          : old.startSeconds,
      };
      return old ? list.map(r => r.id === item.id ? updated : r) : [...list, updated];
    });
  }

  const pages = ["Dashboard", "Statistics", "Reminders", "Settings"];
  return (
    <div className="studio">
      <aside className="rail">
        <div className="brand"><img className="brand-eye" src="/blinksentry.png" alt="" />BlinkSentry</div>
        <nav aria-label="Main navigation">{pages.map((page, i) => (
          <button key={page} aria-current={activePage === page ? "page" : undefined}
            onClick={() => setActivePage(page)}>
            <i className={"nav-symbol symbol-" + i} aria-hidden="true" />{page}
          </button>
        ))}</nav>
        <div className="rail-camera" ref={setCameraPanel} />
      </aside>
      <main className="workspace">
        <header className="mast"><span>{activePage}</span><time>{new Intl.DateTimeFormat(undefined,
          {weekday:"short", month:"short", day:"numeric"}).format(new Date())}</time></header>
        <section className="content">          {/* Keep the camera session mounted when navigating. */}
          <div hidden={activePage !== "Dashboard"}>
            <Dashboard onPrivacy={() => setActivePage("Settings")} cameraPanel={cameraPanel} notificationsEnabled={notificationsEnabled} activity={activity} reminders={reminders} />
          </div>

          {activePage === "Statistics" && <Statistics />}
          {activePage === "Reminders" && <Reminders reminders={reminders} onSave={saveReminder}
            notificationsEnabled={notificationsEnabled}
            onDelete={id => setReminders(list => list.filter(r => r.id !== id))} />}
          {activePage === "Settings" && (
            <Settings
              notificationsEnabled={notificationsEnabled}
              onToggleNotifications={() =>
                setNotificationsEnabled((enabled) => !enabled)
              }
            />
          )}

        </section>
      </main>
    </div>
  );
}
export default App;
