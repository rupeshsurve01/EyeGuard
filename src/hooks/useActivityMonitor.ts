import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { ACTIVITY_CONFIG } from "../config/activity";

interface ActivityMonitor {
  idleSeconds: number;
  isActive: boolean;
  activeSeconds: number;
  sessionSeconds: number;
}

export function useActivityMonitor(): ActivityMonitor {
  const [idleSeconds, setIdleSeconds] = useState(0);
  const [isActive, setIsActive] = useState(true);
  const [activeSeconds, setActiveSeconds] = useState(0);
  const [sessionSeconds, setSessionSeconds] = useState(0);

  const lastCheckTime = useRef<number | null>(null);
  const sessionStartTime = useRef<number | null>(null);

  useEffect(() => {
    if (!isTauri()) {
      return;
    }

    const checkActivity = async () => {
      try {
        const idle = await invoke<number>("get_idle_time");
        const now = Date.now();

        const elapsedSeconds =
          lastCheckTime.current === null
            ? 0
            : (now - lastCheckTime.current) / 1000;

        const hasPollingGap =
          elapsedSeconds > (ACTIVITY_CONFIG.pollingIntervalMs / 1000) * 3;

        if (hasPollingGap) {
          sessionStartTime.current = null;
        }

        setIdleSeconds(idle);

        const active =
          idle < ACTIVITY_CONFIG.idleThresholdSeconds;

        setIsActive(active);

        // Track total active time
        // Do not count a long pause as active time.
if (active && lastCheckTime.current !== null && !hasPollingGap) {
  setActiveSeconds((previous) => previous + elapsedSeconds);
}

        // Track continuous active session
        if (active) {
          if (sessionStartTime.current === null) {
            sessionStartTime.current = now;
          }

          const sessionDuration =
            (now - sessionStartTime.current) / 1000;

          setSessionSeconds(sessionDuration);
        } else {
          sessionStartTime.current = null;
          setSessionSeconds(0);
        }

        lastCheckTime.current = now;
      } catch (error) {
        console.error("Failed to get activity:", error);
      }
    };

    checkActivity();

    const interval = setInterval(
      checkActivity,
      ACTIVITY_CONFIG.pollingIntervalMs
    );

    return () => {
      clearInterval(interval);
    };
  }, []);

  return {
    idleSeconds,
    isActive,
    activeSeconds,
    sessionSeconds,
  };
}