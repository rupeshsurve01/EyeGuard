type Point = { x: number; y: number };
type Gaps = [number, number];
export const EYE_POINTS = [33, 160, 158, 133, 153, 144, 362, 385, 387, 263, 373, 380];

// Eye aspect ratio: mean eyelid gap divided by eye width, in image pixels.
export function eyeGaps(face: Point[], width: number, height: number): Gaps | undefined {
  const distance = (a: Point, b: Point) =>
    Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
  const points = EYE_POINTS.map(i => face[i]);
  if (points.some(p => !p)) return;
  function ratio([a, b, c, d, e, f]: Point[]) {
    const span = distance(a, d);
    return span >= 8 ? (distance(b, f) + distance(c, e)) / (2 * span) : NaN;
  }
  const gaps: Gaps = [ratio(points), ratio(points.slice(6))];
  return gaps.every(Number.isFinite) ? gaps : undefined;
}

export class BlinkCounter {
  total = 0;
  lastDecision = "Waiting for a closure";
  private armed = false;
  private closedAt: number | null = null;
  private lastSample = -Infinity;
  private lastBlink = -Infinity;
  private blinks: number[] = [];
  private threshold = 0.55;
  private history: { time: number; gaps: Gaps; scores: Gaps }[] = [];
  private leftAt = -Infinity;
  private rightAt = -Infinity;
  private geometryConfirmed = false;
  private strongClosure = false;

  setThreshold(value: number) {
    if (!Number.isFinite(value)) return;
    const next = Math.max(0.25, Math.min(0.8, value));
    if (next !== this.threshold) this.resetSequence();
    this.threshold = next;
  }

  resetSequence() {
    this.armed = false;
    this.closedAt = null;
    this.history = [];
    this.leftAt = this.rightAt = -Infinity;
    this.geometryConfirmed = false;
    this.strongClosure = false;
  }

  update(left: number | null, right: number | null, now: number, gaps?: Gaps, wallTime = now) {
    if (now - this.lastSample > 250) this.resetSequence();
    this.lastSample = now;
    if (left === null || right === null || !Number.isFinite(left) || !Number.isFinite(right)) {
      this.lastDecision = "Tracking interrupted";
      this.resetSequence();
      return;
    }
    // Learn each eye's usual opening from recent frames. The upper quartile
    // keeps a few closed frames from pulling the reference down.
    this.history = this.history.filter(sample => now - sample.time <= 3000);
    let narrow = false;
    let restored = false;
    let partial = false;
    if (gaps && this.history.length >= 10) {
      const baseline = (eye: number) => {
        const values = this.history.map(s => s.gaps[eye]).sort((a, b) => a - b);
        return values[Math.floor(values.length * 0.75)];
      };
      const a = baseline(0), b = baseline(1);
      if (a > 0.08 && b > 0.08) {
        const limit = 0.76 - this.threshold * 0.4;
        narrow = gaps[0] < a * limit && gaps[1] < b * limit;
        restored = gaps[0] >= a * 0.82 && gaps[1] >= b * 0.82;
        // A fast blink may only be sampled partway down. Require a rise
        // above each eye's own resting score as well as bilateral narrowing.
        if (!narrow && gaps[0] < a * (limit + 0.11) && gaps[1] < b * (limit + 0.11)) {
          const rise = Math.max(0.07, this.threshold * 0.32);
          partial = [left, right].every((score, eye) => {
            const values = this.history.map(s => s.scores[eye]).sort((x,y) => x-y);
            return score - values[Math.floor(values.length / 2)] >= rise;
          });
        }
      }
    }
    if (gaps) this.history.push({ time: now, gaps, scores: [left, right] });

    // Allow the two eyes to peak on adjacent frames. A weaker score needs
    // matching eyelid movement in both eyes.
    if (left >= this.threshold) this.leftAt = now;
    if (right >= this.threshold) this.rightAt = now;
    const paired = now - this.leftAt <= 65 && now - this.rightAt <= 65;
    const supported = narrow && Math.min(left, right) >= this.threshold * 0.4;
    const reopen = Math.min(0.3, this.threshold * 0.6);
    const open = !narrow && !partial && ((left < reopen && right < reopen) ||
      (restored && Math.max(left, right) < this.threshold));
    const closed = paired || supported || partial;
    if (this.closedAt !== null && narrow) this.geometryConfirmed = true;
    if (open) {
      if (this.closedAt !== null) {
        const duration = now - this.closedAt;
        // A 60 fps camera may capture just one closed frame (~17 ms).
        const minimum = this.geometryConfirmed || this.strongClosure ? 12 : 25;
        if (duration < minimum) this.lastDecision = "Closure too brief";
        else if (duration > 650) this.lastDecision = "Closure too long";
        else if (now - this.lastBlink < 200) this.lastDecision = "Too close to previous count";
        else {
          this.total += 1;
          this.blinks.push(wallTime);
          this.lastDecision = `Counted at ${Math.round(duration)} ms sampled closure`;
          this.lastBlink = now;
        }
      }
      this.closedAt = null;
      this.leftAt = this.rightAt = -Infinity;
      this.geometryConfirmed = false;
      this.strongClosure = false;
      this.armed = true;
    } else if (closed && this.armed) {
      this.closedAt = paired ? Math.min(this.leftAt, this.rightAt) : now;
      this.geometryConfirmed = narrow || partial;
      this.strongClosure = Math.min(left, right) >= Math.max(0.65, this.threshold);
      this.lastDecision = "Closure detected, waiting for reopening";
      this.armed = false;
    } else if (this.armed && Math.max(left, right) >= this.threshold * 0.5) {
      this.lastDecision = "Movement below the two-eye detection criteria";
    }
  }

  lastMinute(now: number) {
    this.blinks = this.blinks.filter((time) => now - time < 60_000);
    return this.blinks.length;
  }
}
