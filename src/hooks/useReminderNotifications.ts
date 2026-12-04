import { useEffect, useRef } from "react";
import { isTauri } from "@tauri-apps/api/core";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import type { Reminder } from "../config/reminders";

type Activity = {
  activeSeconds: number;
  sessionSeconds: number;
};

let permissionRequest: Promise<boolean> | null = null;

async function notify(reminder: Reminder, isEnabled: () => boolean) {
  try {
    permissionRequest ??= (async () => {
      if (await isPermissionGranted()) return true;
      return (await requestPermission()) === "granted";
    })();

    if ((await permissionRequest) && isEnabled()) {
      sendNotification({
        title: reminder.title,
        body: reminder.description,
      });
    }
  } catch (error) {
    permissionRequest = null;
    console.error("Could not send reminder:", error);
  }
}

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
      const current =
        reminder.id === 1
          ? activity.sessionSeconds
          : activity.activeSeconds;
      const prior =
        reminder.id === 1
          ? before.sessionSeconds
          : before.activeSeconds;

      if (
        Math.floor(current / intervalSeconds) >
        Math.floor(prior / intervalSeconds)
      ) {
        void notify(reminder, () => enabledRef.current);
      }
    }
  }, [reminders, activity.activeSeconds, activity.sessionSeconds, notificationsEnabled]);
}
