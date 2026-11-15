import { useState } from "react";

interface Reminder {
  id: number;
  title: string;
  description: string;
  interval: number;
  unit: string;
  enabled: boolean;
}

function Reminders() {
  const [reminders, setReminders] = useState<Reminder[]>([
    {
      id: 1,
      title: "20-20-20 Rule",
      description: "Look at something 20 feet away for 20 seconds.",
      interval: 20,
      unit: "minutes",
      enabled: true,
    },
    {
      id: 2,
      title: "Hydration",
      description: "Take a moment to drink some water.",
      interval: 30,
      unit: "minutes",
      enabled: true,
    },
    {
      id: 3,
      title: "Stretch Break",
      description: "Stand up and stretch your body.",
      interval: 60,
      unit: "minutes",
      enabled: false,
    },
  ]);

  const toggleReminder = (id: number) => {
    setReminders((current) =>
      current.map((reminder) =>
        reminder.id === id
          ? { ...reminder, enabled: !reminder.enabled }
          : reminder
      )
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <p className="text-sm font-medium text-blue-400">
          Reminders
        </p>

        <h1 className="mt-1 text-3xl font-bold text-white">
          Wellness reminders
        </h1>

        <p className="mt-2 text-slate-400">
          Configure reminders to help you take healthy breaks.
        </p>
      </div>

      {/* Reminder List */}
      <div className="space-y-4">
        {reminders.map((reminder) => (
          <div
            key={reminder.id}
            className="rounded-2xl border border-slate-800 bg-slate-900 p-5"
          >
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-500/10 text-xl">
                  {reminder.id === 1 && "👁️"}
                  {reminder.id === 2 && "💧"}
                  {reminder.id === 3 && "🧘"}
                </div>

                <div>
                  <h2 className="font-semibold text-white">
                    {reminder.title}
                  </h2>

                  <p className="mt-1 text-sm text-slate-400">
                    {reminder.description}
                  </p>
                </div>
              </div>

              <button
                onClick={() => toggleReminder(reminder.id)}
                className={`relative h-6 w-11 rounded-full transition ${
                  reminder.enabled
                    ? "bg-blue-600"
                    : "bg-slate-700"
                }`}
                aria-label={`Toggle ${reminder.title}`}
              >
                <span
                  className={`absolute top-1 h-4 w-4 rounded-full bg-white transition ${
                    reminder.enabled
                      ? "left-6"
                      : "left-1"
                  }`}
                />
              </button>
            </div>

            {/* Interval */}
            <div className="mt-5 flex items-center justify-between rounded-xl bg-slate-950 p-4">
              <div>
                <p className="text-xs text-slate-500">
                  Reminder interval
                </p>

                <p className="mt-1 text-sm font-medium text-slate-300">
                  Every {reminder.interval} {reminder.unit}
                </p>
              </div>

              <span
                className={`rounded-full px-3 py-1 text-xs font-medium ${
                  reminder.enabled
                    ? "bg-green-500/10 text-green-400"
                    : "bg-slate-800 text-slate-500"
                }`}
              >
                {reminder.enabled ? "Active" : "Disabled"}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Information */}
      <div className="rounded-2xl border border-blue-500/20 bg-blue-500/5 p-5">
        <h3 className="font-semibold text-blue-400">
          About reminders
        </h3>

        <p className="mt-2 text-sm leading-6 text-slate-400">
          These settings control which wellness reminders EyeGuard
          will use. Notification scheduling will be connected to the
          native desktop layer later.
        </p>
      </div>
    </div>
  );
}

export default Reminders;