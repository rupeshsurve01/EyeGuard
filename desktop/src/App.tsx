import { useEffect, useState } from "react";
import { readSetting, saveSetting } from "./lib/privacy";
import Icon from "./components/Icon";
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

  const pages = ["Dashboard", "Statistics", "Reminders", "Settings"] as const;
  return (
    <div className="studio" data-page={activePage}>
      <aside className="rail">
        <div className="brand"><img className="brand-eye" src="/blinksentry.png" alt="" />BlinkSentry</div>
        <nav aria-label="Main navigation">{pages.map(page => (
          <button key={page} aria-current={activePage === page ? "page" : undefined}
            onClick={() => {
              if (page !== activePage) window.scrollTo(0, 0);
              setActivePage(page);
            }}>
            <Icon name={page} />{page}
          </button>
        ))}</nav>
        <div className="rail-camera" ref={setCameraPanel} />
        <div className="private-note"><Icon name="shield" size={16}/>On this device only</div>
      </aside>
      <main className="workspace">
        <section className="content">
          {/* Keep the camera session mounted when navigating. */}
          <div className="dashboard-page" hidden={activePage !== "Dashboard"}>
            <Dashboard onNavigate={page => { window.scrollTo(0, 0); setActivePage(page); }} cameraPanel={cameraPanel} notificationsEnabled={notificationsEnabled} activity={activity} reminders={reminders} />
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
