export const defaults = { enabled: false, near: 40, close: 25 };
export type DistanceOptions = typeof defaults;
export const settingsKey = "eyeguard-distance-reminders";
export const lastKey = settingsKey + "-last";
const cooldown = 15 * 60_000;
const trackingGrace = 2000;

export const distanceMessage = {
  title: "A little more room?",
  description: "You seem close to the camera. Try sitting back a little.",
};

function remainingCooldown(now: number, last: number) {
  return last > 0 && now >= last ? Math.max(0, cooldown - (now - last)) : 0;
}

export function loadOptions(): DistanceOptions {
  try {
    const { enabled, near, close } = JSON.parse(localStorage.getItem(settingsKey) || "{}");
    if (Number.isInteger(near) && Number.isInteger(close) &&
        close >= 10 && close < near && near <= 80)
      return { enabled: enabled === true, near, close };
  } catch { /* Use defaults if preferences are unavailable. */ }
  return defaults;
}

export class DistanceTimer {
  private nearMs = 0;
  private closeMs = 0;
  private lastFrame = -Infinity;
  private lastValid = -Infinity;
  private previous = Infinity;
  private options?: DistanceOptions;

  reset() {
    this.nearMs = this.closeMs = 0;
    this.lastFrame = this.lastValid = -Infinity;
    this.previous = Infinity;
  }

  status(wallTime: number, lastAlert: number) {
    const wait = Math.ceil(remainingCooldown(wallTime, lastAlert) / 1000);
    if (wait) return `Next reminder available in ${Math.floor(wait / 60)}:${String(wait % 60).padStart(2, "0")}.`;
    if (this.previous === Infinity) return "Paused. Waiting for a clear distance reading.";
    if (!this.options || this.previous >= this.options.near) return "Outside the reminder range.";
    const remaining = Math.min(30_000 - this.nearMs,
      this.previous < this.options.close ? 15_000 - this.closeMs : Infinity);
    return remaining > 0 ? `Reminder in ${Math.ceil(remaining / 1000)} tracked seconds.` : "Sending reminder…";
  }

  // Frame time is monotonic. Wall time is only used for the cross-session cooldown.
  update(cm: number | undefined, options: DistanceOptions,
         now: number, wallTime: number, lastAlert: number) {
    if (this.options !== options || now - this.lastFrame > 750 || now < this.lastFrame ||
        now - this.lastValid > trackingGrace)
      this.reset();
    this.options = options;
    const elapsed = now - this.lastFrame;
    this.lastFrame = now;
    if (!options.enabled || cm === undefined || !Number.isFinite(cm) || cm <= 0) {
      if (!options.enabled) this.reset();
      this.previous = Infinity;
      return false;
    }
    this.lastFrame = this.lastValid = now;
    if (cm >= options.near) this.nearMs = 0;
    else if (this.previous < options.near) this.nearMs += elapsed;
    if (cm >= options.close) this.closeMs = 0;
    else if (this.previous < options.close) this.closeMs += elapsed;
    this.previous = cm;
    if (remainingCooldown(wallTime, lastAlert)) return false;
    return this.nearMs >= 30_000 || this.closeMs >= 15_000;
  }
}
