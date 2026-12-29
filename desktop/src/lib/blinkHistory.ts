export type DistanceTotals = { ms: number; closeMs: number };
export type Day = { blinks: number; ms: number; distance?: DistanceTotals };
export const CLOSE_CM = 40;

export function closePercent(distance?: DistanceTotals) {
  return distance?.ms ? (distance.closeMs / distance.ms) * 100 : null;
}

export function formatPercent(value: number) {
  if (value > 0 && value < 1) return "<1%";
  if (value > 99 && value < 100) return ">99%";
  return Math.round(value) + "%";
}

export function duration(ms: number) {
  if (ms > 0 && ms < 1000) return "<1s";
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return seconds + "s";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + "m " + seconds % 60 + "s";
  return Math.floor(minutes / 60) + "h " + minutes % 60 + "m";
}

export function distanceTotal(days: Day[]): DistanceTotals {
  return days.reduce((sum, day) => ({
    ms: sum.ms + (day.distance?.ms ?? 0),
    closeMs: sum.closeMs + (day.distance?.closeMs ?? 0),
  }), { ms: 0, closeMs: 0 });
}
const prefix = "eyeguard-history-v1-";
const historyKey = /^eyeguard-history-v1-(\d{4}-\d{2}-\d{2})$/;
export const retentionOptions = [0, 7, 30, 90, -1] as const;
export type Retention = typeof retentionOptions[number]; // 0 pauses saving, -1 keeps until deleted

export function localDay(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join("-");
}

export function shiftDay(date: Date, days: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12);
}

export function rate(day: Day) {
  return day.ms >= 60000 ? day.blinks * 60000 / day.ms : null;
}

// Share totals across camera restarts. Only daily counts and durations go to disk.
export class BlinkHistory {
  private days = new Map<string, Day>();
  private pending = new Set<string>();
  private lastSave = 0;
  storageError = false;
  private retention: Retention = -1;
  private lastPruned = "";

  setRetention(days: Retention, now = new Date()) {
    this.retention = days;
    this.lastPruned = "";
    if (!days) this.pending.clear();
    return this.prune(now);
  }

  prune(now = new Date()) {
    if (this.retention <= 0 || localDay(now) === this.lastPruned) return true;
    const cutoff = localDay(shiftDay(now, 1 - this.retention));
    const ok = this.removeDays(day => day < cutoff);
    if (ok) this.lastPruned = localDay(now);
    return ok;
  }

  clear() {
    const ok = this.removeDays(() => true);
    this.lastSave = 0;
    if (ok) this.storageError = false;
    return ok;
  }

  // Include dirty and cached days even if they have never reached disk.
  // Iterate backwards so removing a storage key cannot skip its neighbour.
  private removeDays(matches: (day: string) => boolean) {
    for (const key of this.days.keys()) {
      if (matches(key)) {
        this.days.delete(key);
        this.pending.delete(key);
      }
    }
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        const day = key && historyKey.exec(key)?.[1];
        if (key && day && matches(day)) localStorage.removeItem(key);
      }
      return true;
    } catch {
      this.storageError = true;
      return false;
    }
  }

  invalidate() {
    this.days.clear();
    this.pending.clear();
    this.lastPruned = "";
  }

  get(key: string): Day {
    const cached = this.days.get(key);
    if (cached) return cached;
    let day: Day = { blinks: 0, ms: 0 };
    try {
      const saved = JSON.parse(localStorage.getItem(prefix + key) ?? "null");
      if (saved && Number.isSafeInteger(saved.blinks) && saved.blinks >= 0 &&
          Number.isFinite(saved.ms) && saved.ms >= 0) {
        day = { blinks: saved.blinks, ms: saved.ms };
        const d = saved.distance;
        if (d && Number.isFinite(d.ms) && d.ms > 0 && Number.isFinite(d.closeMs) &&
            d.closeMs >= 0 && d.closeMs <= d.ms) {
          day.distance = { ms: d.ms, closeMs: d.closeMs };
        }
      }
    } catch {
      this.storageError = true;
    }
    this.days.set(key, day);
    return day;
  }

  record(end: Date, ms: number, blinked: boolean) {
    this.recordInterval(end, ms, blinked, (day, part) => { day.ms += part; });
  }

  recordDistance(end: Date, ms: number, close: boolean) {
    this.recordInterval(end, ms, false, (day, part) => {
      if (part <= 0) return;
      const distance = day.distance ??= { ms: 0, closeMs: 0 };
      distance.ms += part;
      if (close) distance.closeMs += part;
    });
  }

  private recordInterval(end: Date, ms: number, blinked: boolean, add: (day: Day, part: number) => void) {
    if (!this.retention || !(ms > 0 && ms <= 250)) return;
    const midnight = new Date(end.getFullYear(), end.getMonth(), end.getDate()).getTime();
    const previous = Math.max(0, ms - (end.getTime() - midnight));
    if (previous > 0) {
      const yesterday = localDay(new Date(midnight - 1));
      add(this.get(yesterday), previous);
      this.pending.add(yesterday);
    }
    const key = localDay(end);
    const today = this.get(key);
    add(today, ms - previous);
    if (blinked) today.blinks++;
    this.pending.add(key);
    if (blinked || Math.abs(end.getTime() - this.lastSave) >= 1000) {
      this.lastSave = end.getTime();
      this.flush();
    }
  }

  flush() {
    for (const key of this.pending) {
      try {
        localStorage.setItem(prefix + key, JSON.stringify(this.days.get(key)));
        this.pending.delete(key);
      } catch {
        this.storageError = true;
      }
    }
  }
}

export const historyStore = new BlinkHistory();
historyStore.setRetention(0);

// Only count intervals bounded by two fresh measurements in the same session.
// A held number during a blink has no estimateCm, so it cannot add time.
export class DistanceSession {
  private previous = -Infinity;
  private lastCm = 0;

  reset() {
    this.previous = -Infinity;
  }

  sample(now: number, end: Date, cm: number | undefined, active: boolean, store = historyStore) {
    if (!active || cm === undefined || !Number.isFinite(cm) || cm <= 0) {
      this.reset();
      return;
    }
    const elapsed = now - this.previous;
    if (elapsed > 0 && elapsed <= 250) {
      store.recordDistance(end, elapsed, this.lastCm < CLOSE_CM);
    }
    this.previous = now;
    this.lastCm = cm;
  }
}
