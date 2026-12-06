import { useEffect, useState } from "react";
import Dashboard from "./pages/Dashboard";
import Statistics from "./pages/Statistics";
import Reminders from "./pages/Reminders";
import Settings from "./pages/Settings";
import { useActivityMonitor } from "./hooks/useActivityMonitor";
import { INITIAL_REMINDERS } from "./config/reminders";
import type { Reminder } from "./config/reminders";
import { useReminderNotifications } from "./hooks/useReminderNotifications";

function App() {
  const [activePage, setActivePage] = useState("Dashboard");
  const [cameraPanel, setCameraPanel] = useState<HTMLDivElement | null>(null);
  const activity = useActivityMonitor();

  const [reminders, setReminders] = useState<Reminder[]>(() =>
    INITIAL_REMINDERS.map((reminder) => {
      const saved = localStorage.getItem(`eyeguard-reminder-${reminder.id}`);

      return {
        ...reminder,
        enabled: saved === null ? reminder.enabled : saved === "true",
      };
    }),
  );

  const [notificationsEnabled, setNotificationsEnabled] = useState(
    () => localStorage.getItem("eyeguard-notifications") !== "false",
  );

  useReminderNotifications(reminders, activity, notificationsEnabled);

  useEffect(() => {
    reminders.forEach((reminder) => {
      localStorage.setItem(
        `eyeguard-reminder-${reminder.id}`,
        String(reminder.enabled),
      );
    });
  }, [reminders]);

  useEffect(() => {
    localStorage.setItem("eyeguard-notifications", String(notificationsEnabled));
  }, [notificationsEnabled]);

  const toggleReminder = (id: number) => {
    setReminders((current) =>
      current.map((reminder) =>
        reminder.id === id
          ? { ...reminder, enabled: !reminder.enabled }
          : reminder,
      ),
    );
  };

  const pages = ["Dashboard", "Statistics", "Reminders", "Settings"];
  return (
    <div className="studio">
      <aside className="rail">
        <div className="brand"><i className="brand-eye" aria-hidden="true" />EyeGuard</div>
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
            <Dashboard cameraPanel={cameraPanel} notificationsEnabled={notificationsEnabled} activity={activity} reminders={reminders} />
          </div>

          {activePage === "Statistics" && <Statistics />}
          {activePage === "Reminders" && <Reminders reminders={reminders} onToggle={toggleReminder} />}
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
