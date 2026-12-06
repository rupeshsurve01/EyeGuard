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

  const menuItems = [
    { name: "Dashboard", icon: "▦" },
    { name: "Statistics", icon: "◒" },
    { name: "Reminders", icon: "◷" },
    { name: "Settings", icon: "⚙" },
  ];

  return (
    <div className="flex min-h-screen bg-slate-950 text-white">
      {/* Sidebar */}
      <aside className="flex w-64 flex-col border-r border-slate-800 bg-slate-900">
        {/* Logo */}
        <div className="flex h-20 items-center gap-3 border-b border-slate-800 px-6">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-xl">
            🛡
          </div>

          <div>
            <h1 className="text-lg font-bold">EyeGuard</h1>
            <p className="text-xs text-slate-400">Screen Wellness</p>
          </div>
        </div>

        <div ref={setCameraPanel} />

        {/* Navigation */}
        <nav className="flex-1 space-y-2 p-4">
          {menuItems.map((item) => (
            <button
              key={item.name}
              onClick={() => setActivePage(item.name)}
              className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left transition ${
                activePage === item.name
                  ? "bg-blue-600 text-white"
                  : "text-slate-400 hover:bg-slate-800 hover:text-white"
              }`}
            >
              <span className="w-6 text-center text-lg">{item.icon}</span>

              <span className="font-medium">{item.name}</span>
            </button>
          ))}
        </nav>

        {/* Status */}
        <div className="border-t border-slate-800 p-4">
          <div className="rounded-xl bg-slate-800 p-4">
            <div className="mb-2 flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-green-500" />

              <span className="text-sm font-medium">EyeGuard Active</span>
            </div>

            <p className="text-xs text-slate-400">
              Monitoring your screen activity
            </p>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1">
        {/* Header */}
        <header className="flex h-20 items-center justify-between border-b border-slate-800 bg-slate-950 px-8">
          <div>
            <h2 className="text-xl font-semibold">{activePage}</h2>

            <p className="text-sm text-slate-400">
              Take care of your eyes while you work.
            </p>
          </div>

          <button
            onClick={() => setActivePage("Settings")}
            className="rounded-xl border border-slate-700 px-4 py-2 text-slate-300 transition hover:bg-slate-800"
          >
            ⚙ Settings
          </button>
        </header>

        {/* Page Content */}
        <section className="p-8">
          {/* Keep the camera session mounted when navigating. */}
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

          {activePage !== "Dashboard" &&
            activePage !== "Statistics" &&
            activePage !== "Reminders" &&
            activePage !== "Settings" && (
              <div className="flex min-h-[400px] items-center justify-center rounded-2xl border border-slate-800 bg-slate-900">
                <div className="text-center">
                  <h2 className="text-2xl font-bold">{activePage}</h2>

                  <p className="mt-2 text-slate-400">
                    This section will be built next.
                  </p>
                </div>
              </div>
            )}
        </section>
      </main>
    </div>
  );
}

export default App;
