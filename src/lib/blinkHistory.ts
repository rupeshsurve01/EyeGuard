export type Day = { blinks: number; ms: number };
const prefix = "eyeguard-history-v1-";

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

  get(key: string): Day {
    const cached = this.days.get(key);
    if (cached) return cached;
    let day = { blinks: 0, ms: 0 };
    try {
      const saved = JSON.parse(localStorage.getItem(prefix + key) ?? "null");
      if (saved && Number.isSafeInteger(saved.blinks) && saved.blinks >= 0 &&
          Number.isFinite(saved.ms) && saved.ms >= 0) {
        day = { blinks: saved.blinks, ms: saved.ms };
      }
    } catch {
      this.storageError = true;
    }
    this.days.set(key, day);
    return day;
  }

  record(end: Date, ms: number, blinked: boolean) {
    if (!(ms > 0 && ms <= 250)) return;
    const midnight = new Date(end.getFullYear(), end.getMonth(), end.getDate()).getTime();
    const previous = Math.max(0, ms - (end.getTime() - midnight));
    if (previous > 0) {
      const yesterday = localDay(new Date(midnight - 1));
      this.get(yesterday).ms += previous;
      this.pending.add(yesterday);
    }
    const key = localDay(end);
    const today = this.get(key);
    today.ms += ms - previous;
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
