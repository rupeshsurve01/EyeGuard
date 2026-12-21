import { useEffect, useRef } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { notify } from "../lib/notify";
import { elapsed, type Reminder } from "../config/reminders";

type Activity = {
  activeSeconds: number;
  sessionSeconds: number;
};

export function useReminderNotifications(
  reminders: Reminder[],
  activity: Activity,
  notificationsEnabled: boolean,
) {
  const previous = useRef<Activity>({
    activeSeconds: 0,
    sessionSeconds: 0,
  });
  const enabledRef = useRef(notificationsEnabled);
  enabledRef.current = notificationsEnabled;

  useEffect(() => {
    const before = previous.current;
    previous.current = {
      activeSeconds: activity.activeSeconds,
      sessionSeconds: activity.sessionSeconds,
    };

    if (!isTauri() || !notificationsEnabled) return;

    for (const reminder of reminders) {
      if (!reminder.enabled) continue;

      const intervalSeconds = reminder.interval * 60;
      const current = elapsed(reminder, activity);
      const prior = elapsed(reminder, before);

      if (
        Math.floor(current / intervalSeconds) >
        Math.floor(prior / intervalSeconds)
      ) {
        void notify(reminder, () => enabledRef.current);
      }
    }
  }, [reminders, activity.activeSeconds, activity.sessionSeconds, notificationsEnabled]);
}
