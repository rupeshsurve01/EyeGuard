export const WINDOW_MS = 5 * 60_000;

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
    return {
      reliable: this.reliable,
      seconds: Math.min(300, Math.floor(this.elapsed / 1000)),
      average: this.reliable && this.elapsed >= WINDOW_MS ? this.events.length / 5 : null,
    };
  }
}

const messages = {
  15: [
    "Give your eyes a little rest. Look away and blink gently.",
    "Pause for a moment. Let your eyes relax.",
    "Look into the distance and take a few easy blinks.",
  ],
  30: [
    "Take a moment to blink naturally.",
    "A little blink break?",
    "Relax your gaze and blink gently.",
  ],
};

export function reminderPlan(average: number | null, last: number, now: number) {
  if (average === null || !Number.isFinite(average) || average < 0 || average >= 10) return null;
  const minutes = average < 5 ? 15 : 30;
  const remaining = last > 0 ? Math.max(0, last + minutes * 60_000 - now) : 0;
  return { minutes, remaining, messages: messages[minutes] };
}
