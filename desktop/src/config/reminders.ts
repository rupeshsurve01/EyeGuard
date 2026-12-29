export interface Reminder {
  startSeconds?: number;
  id: number;
  title: string;
  description: string;
  interval: number;
  unit: string;
  enabled: boolean;
}

export const INITIAL_REMINDERS: Reminder[] = [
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
];
export function elapsed(r: Reminder, activity: { sessionSeconds: number; activeSeconds: number }) {
  const clock = r.id === 1 ? activity.sessionSeconds : activity.activeSeconds;
  return Math.max(0, clock - (r.startSeconds ?? 0));
}

const key = "eyeguard-reminders-v1";

export function saveReminders(list: Reminder[]) {
  try {
    localStorage.setItem(key, JSON.stringify(list.map(({ startSeconds, ...settings }) => settings)));
  } catch { /* Keep the current reminders in memory. */ }
}

export function loadReminders(): Reminder[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? "null");
    if (Array.isArray(list) && list.length && list.every(r =>
      Number.isSafeInteger(r?.id) && r.id > 0 && typeof r.title === "string" &&
      typeof r.description === "string" && typeof r.enabled === "boolean" &&
      Number.isInteger(r.interval) && r.interval > 0 && r.interval <= 1440
    )) return list;
  } catch {
    // Recover the original switches if the saved list is unreadable.
  }
  return INITIAL_REMINDERS.map(r => {
    let saved: string | null = null;
    try { saved = localStorage.getItem("eyeguard-reminder-" + r.id); } catch { /* Use defaults. */ }
    return { ...r, enabled: saved === null ? r.enabled : saved === "true" };
  });
}
