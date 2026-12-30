const MINUTE = 60_000;
export const WINDOW_MS = 5 * MINUTE;
const RESPONSE_MS = 2 * MINUTE;
const QUIET_MS = 15 * MINUTE;
const TREND_DELTA = 2;

// Advance the clock only between reliable observations. A short dropout
// pauses collection. A longer absence starts a fresh five-minute sample.
export class BlinkWindow {
  private elapsed = 0;
  private previous = -Infinity;
  private lastGood = -Infinity;
  private events: number[] = [];
  reliable = false;

  update(now: number, usable: boolean, blinked: boolean) {
    if (now - this.lastGood > 5000 && this.elapsed > 0) {
      this.elapsed = 0;
      this.events = [];
      this.previous = -Infinity;
    }
    const delta = now - this.previous;
    this.reliable = usable && delta > 0 && delta <= 250;
    this.previous = usable ? now : -Infinity;
    if (!usable) return 0;
    this.lastGood = now;
    if (!this.reliable) return 0;
    this.elapsed += delta;
    if (blinked) this.events.push(this.elapsed);
    while (this.events.length && this.events[0] <= this.elapsed - WINDOW_MS) {
      this.events.shift();
    }
    return delta;
  }

  snapshot() {
    const cutoff = this.elapsed - RESPONSE_MS;
    return {
      reliable: this.reliable,
      trackedMs: this.elapsed,
      recent: this.reliable && cutoff >= 0
        ? this.events.filter(time => time > cutoff).length / 2 : null,
      seconds: Math.min(300, Math.floor(this.elapsed / 1000)),
      average: this.reliable && this.elapsed >= WINDOW_MS ? this.events.length / 5 : null,
    };
  }
}

export type BlinkStats = ReturnType<BlinkWindow["snapshot"]>;
export type BlinkKind = "first" | "lower" | "steady" | "recovered";
export function blinkMessage(kind: BlinkKind, rate: number, previous?: number) {
  const copy = {
    first: ["A little blink break?", "Look away for a moment and blink gently."],
    lower: ["You're blinking less often", "Pause for a moment and blink gently."],
    steady: ["Time for a little eye break", "Look into the distance and relax your eyes."],
    recovered: ["Your blink rate is back up", "Nice work. We'll stay quiet for now."],
  };
  const [title, description] = copy[kind];
  const comparison = previous === undefined ? "" : previous + " → ";
  return { title, description, blink: { kind, label: comparison + rate + " blinks/min" } };
}

// Only send times survive a restart. Rates belong to one continuous tracking session.
export function sentTimes(value: unknown, now: number) {
  if (!Array.isArray(value)) return [];
  return value.filter((t): t is number => Number.isFinite(t) && t > 0 && t <= now)
    .sort((a, b) => a - b).slice(-3);
}

export type Checkpoint = { trackedMs: number; rate: number; recoveredFrom?: number };
type Plan = {
  status: string;
  trend?: string;
  message?: ReturnType<typeof blinkMessage>;
  next?: Checkpoint;
};

function countdown(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

// Follow-ups use tracked time. The notification budget uses real time, even
// when the camera is stopped or BlinkSentry restarts.
export function reminderPlan(stats: BlinkStats, last: Checkpoint | null, sent: number[],
                             now: number, celebrate: boolean): Plan {
  const { trackedMs, average, recent } = stats;
  if (!stats.reliable || average === null || recent === null ||
      !Number.isFinite(average) || !Number.isFinite(recent) || average < 0 || recent < 0) {
    return { status: "Collecting reliable tracking time · " + countdown(Math.max(0, WINDOW_MS - trackedMs)) + " left" };
  }
  const history = sentTimes(sent, now);
  const latest = history[history.length - 1] ?? -Infinity;
  const capped = history.length === 3 && latest - history[0] < QUIET_MS;
  const quiet = capped ? latest + QUIET_MS - now : 0;
  const since = last ? trackedMs - last.trackedMs : 0;
  const normal = { status: "No blink reminder needed." };
  // Quiet time suppresses pop-ups, while progress can still be seen on the dashboard.
  const delta = last ? recent - last.rate : 0;
  const up = delta >= TREND_DELTA;
  const down = delta <= -TREND_DELTA;
  const trend = last && since >= RESPONSE_MS && last.recoveredFrom === undefined
    ? (up ? "You're blinking more often" : down ? "You're blinking less often" : "About the same")
      + " · " + last.rate + " → " + recent + " blinks/min"
    : undefined;
  if (quiet > 0) return { trend, status: "Blink reminders quiet for " + countdown(quiet) + "." };
  if (last && last.recoveredFrom === undefined && !capped && since >= RESPONSE_MS && recent >= 10) {
    return {
      status: "Follow-ups stopped.",
      next: { trackedMs, rate: recent, recoveredFrom: last.rate },
      message: up && celebrate
        ? blinkMessage("recovered", recent, last.rate) : undefined,
    };
  }
  if (last?.recoveredFrom !== undefined && since < WINDOW_MS) {
    // A low five-minute average may still include the minutes before recovery.
    return {
      status: "Follow-ups stopped. Checking a fresh five-minute average.",
      trend: since < 30_000 && last.rate - last.recoveredFrom >= TREND_DELTA
        ? "Your blink rate went up · " + last.recoveredFrom + " → " + last.rate + " blinks/min" : undefined,
    };
  }
  if (!last || last.recoveredFrom !== undefined || capped) {
    if (average >= 10) return normal;
    const wait = latest + WINDOW_MS - now;
    if (wait > 0) return { status: "Next check in " + countdown(wait) + "." };
    return { status: "Blink break due.", message: blinkMessage("first", average),
      next: { trackedMs, rate: average } };
  }
  if (since < RESPONSE_MS) {
    return { status: "Checking your response in " + countdown(RESPONSE_MS - since) + "." };
  }
  if (average >= 10) return { ...normal, next: { trackedMs, rate: average, recoveredFrom: last.rate } };
  const wait = (up ? 7 : recent < 5 ? 3 : 5) * MINUTE - since;
  if (wait > 0) return { trend, status: "Next check in " + countdown(wait) + " if this rate continues." };
  // An improvement below 10 gets extra time and only a neutral break suggestion.
  return { status: "Blink break due.", trend, next: { trackedMs, rate: recent },
    message: blinkMessage(down ? "lower" : "steady", recent, down ? last.rate : undefined) };
}
