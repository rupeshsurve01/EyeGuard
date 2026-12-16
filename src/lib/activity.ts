import { ACTIVITY_CONFIG } from "../config/activity.ts";

export interface Activity {
  mode: "active" | "viewing" | "idle";
  idleSeconds: number;
  activeSeconds: number;
  sessionSeconds: number;
  checkedAt: number | null;
}

export const initialActivity: Activity = {
  mode: "active",
  idleSeconds: 0,
  activeSeconds: 0,
  sessionSeconds: 0,
  checkedAt: null,
};

// A recent face can keep a session alive while reading. Eye measurements
// still have their own validity checks, including during the grace period.
export function updateActivity(
  previous: Activity,
  now: number,
  idleSeconds: number,
  lastFaceAt: number | null,
): Activity {
  const faceAge = lastFaceAt === null ? Infinity : now - lastFaceAt;
  const present = faceAge >= 0 && faceAge < ACTIVITY_CONFIG.faceGraceMs;
  const mode = idleSeconds < ACTIVITY_CONFIG.idleThresholdSeconds
    ? "active" : present ? "viewing" : "idle";

  // Only credit intervals between active observations. A sleep, clock
  // change or a return from idle starts a fresh continuous session.
  const delta = previous.checkedAt === null ? 0 : now - previous.checkedAt;
  const continuous = previous.mode !== "idle" && mode !== "idle" &&
    delta >= 0 && delta <= ACTIVITY_CONFIG.pollingIntervalMs * 3;
  const seconds = continuous ? delta / 1000 : 0;
  return {
    mode,
    idleSeconds,
    checkedAt: now,
    activeSeconds: previous.activeSeconds + seconds,
    sessionSeconds: continuous ? previous.sessionSeconds + seconds : 0,
  };
}
