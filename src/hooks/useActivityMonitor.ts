import { useCallback, useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { ACTIVITY_CONFIG } from "../config/activity";
import { initialActivity, updateActivity } from "../lib/activity";

export function useActivityMonitor() {
  const [activity, setActivity] = useState(initialActivity);
  const lastFaceAt = useRef<number | null>(null);

  // Camera frames arrive much faster than the session clock. Updating a ref
  // keeps the camera subscription stable without re-rendering the entire app.
  const reportFace = useCallback((at: number | null) => {
    lastFaceAt.current = at;
  }, []);

  useEffect(() => {
    if (!isTauri()) return;

    let disposed = false;
    let pending = false;
    const checkActivity = async () => {
      if (pending) return;
      pending = true;
      try {
        const idle = await invoke<number>("get_idle_time");
        if (disposed) return;
        const now = Date.now();
        const faceAt = lastFaceAt.current;
        setActivity(previous => updateActivity(previous, now, idle, faceAt));
      } catch (error) {
        console.error("Failed to get activity:", error);
      } finally {
        pending = false;
      }
    };

    void checkActivity();
    const interval = window.setInterval(checkActivity, ACTIVITY_CONFIG.pollingIntervalMs);
    return () => {
      disposed = true;
      window.clearInterval(interval);
    };
  }, []);

  return { ...activity, isActive: activity.mode !== "idle", reportFace };
}
