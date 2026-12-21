type Point = { x: number; y: number };
type Gaps = [number, number];
type Observation = { time: number; previousTime: number; gaps: Gaps; scores: Gaps; pitch?: number };
export const EYE_POINTS = [33, 160, 158, 133, 153, 144, 362, 385, 387, 263, 373, 380];

// Eye aspect ratio: mean eyelid gap divided by eye width, in image pixels.
export function eyeGaps(face: Point[], width: number, height: number): Gaps | undefined {
  const points = EYE_POINTS.map(i => face[i]);
  if (points.some(p => !p)) return;
  function ratio([a, b, c, d, e, f]: Point[]) {
    const dx = (d.x - a.x) * width, dy = (d.y - a.y) * height;
    // Measure across the lids, perpendicular to the corner-to-corner line.
    // Sideways displacement of a landmark must not keep a closed eye "open".
    const across = (p: Point, q: Point) =>
      Math.abs(dx * (p.y - q.y) * height - dy * (p.x - q.x) * width);
    const spanSquared = dx * dx + dy * dy;
    return spanSquared >= 64 ? (across(b, f) + across(c, e)) / (2 * spanSquared) : NaN;
  }
  const gaps: Gaps = [ratio(points), ratio(points.slice(6))];
  return gaps.every(Number.isFinite) ? gaps : undefined;
}

const minRestGap = 0.065;

// Check the change from each side of the dip separately. A small eye
// opening gives less geometric evidence, so require a stronger score rise.
function deeperThan(dip: Observation, open: Observation, threshold: number) {
  if (dip.pitch !== undefined && open.pitch !== undefined &&
      Math.abs(dip.pitch - open.pitch) > 0.06) return false;
  for (let i = 0; i < 2; i++) {
    const gap = open.gaps[i];
    const small = gap < 0.08;
    if (gap < minRestGap || gap - dip.gaps[i] < Math.max(small ? 0.02 : 0.025, gap * (0.13 + threshold * 0.2))) return false;
    if (dip.scores[i] - open.scores[i] < Math.max(small ? 0.16 : 0.09, threshold * 0.24)) return false;
  }
  return true;
}

// Geometry and model scores can peak on consecutive frames. Keep the two
// eyes together for each signal so alternating winks cannot form a blink.
function adjacentPeak(a: Observation, b: Observation) {
  if (b.time - a.time > 45 || (a.pitch !== undefined && b.pitch !== undefined &&
      Math.abs(a.pitch - b.pitch) > 0.04)) return;
  const stronger = (x: Gaps, y: Gaps) => x[0] > y[0] && x[1] > y[1];
  if (stronger(a.gaps, b.gaps) && stronger(a.scores, b.scores)) return { ...b, scores: a.scores };
  if (stronger(b.gaps, a.gaps) && stronger(b.scores, a.scores)) return { ...a, scores: b.scores };
}

// A pronounced dip can separate two blinks even when the eyes only
// partially reopen. Require both measures to recover in each eye.
function strongRecovery(dip: Observation, open: Observation) {
  return open.gaps.every((gap, eye) =>
    gap >= minRestGap && dip.gaps[eye] <= gap * 0.55 &&
    open.scores[eye] <= 0.80 && dip.scores[eye] - open.scores[eye] >= 0.20);
}

function fastClosure(history: Observation[], after: Observation, threshold: number, reviewedThrough: number) {
  // Walk back from reopening, allowing intermediate frames on both slopes.
  // Bound the search by elapsed time so a faster camera can capture more steps.
  let newer = after;
  let dip: Observation | undefined;
  for (let i = history.length - 1; i >= 0; i--) {
    const sample = history[i];
    const interval = newer.time - sample.time;
    if (after.time - sample.time > 220 || sample.time < reviewedThrough ||
        newer.previousTime !== sample.time || interval < 12 || interval > 110) break;
    if (sample.pitch !== undefined && after.pitch !== undefined &&
        Math.abs(sample.pitch - after.pitch) > 0.06) break;
    if (dip && deeperThan(dip, sample, threshold)) {
      const strong = strongRecovery(dip, sample) && strongRecovery(dip, after);
      if (strong || sample.gaps.every((gap, eye) =>
        Math.min(gap, after.gaps[eye]) >= 0.82 * Math.max(gap, after.gaps[eye]))) {
        return { time: dip.time, before: sample.time, strong };
      }
    }
    if (sample.time > reviewedThrough && after.time - sample.time <= 140) {
      if (deeperThan(sample, after, threshold)) dip = sample;
      else if (!dip && newer !== after) {
        const peak = adjacentPeak(sample, newer);
        if (peak && deeperThan(peak, after, threshold)) dip = peak;
      }
    }
    newer = sample;
  }
  return null;
}

function recoveredFromDip(before: Observation, dip: Observation, after: Observation, rise: number, threshold: number) {
  // At a tilted angle the eyes can recover unevenly. Require recovery
  // in each signal and at least 40% recovery on average across all four.
  let recovery = 0;
  for (let eye = 0; eye < 2; eye++) {
    const gap = before.gaps[eye];
    const drop = gap - dip.gaps[eye];
    const jump = dip.scores[eye] - before.scores[eye];
    const regained = after.gaps[eye] - dip.gaps[eye];
    const released = dip.scores[eye] - after.scores[eye];
    if (drop < Math.max(0.025, gap * (0.10 + 0.06 * threshold)) || jump < rise ||
        regained < Math.max(0.012, drop * 0.25) || released < Math.max(0.05, jump * 0.25)) return false;
    recovery += Math.min(1, regained / drop) + Math.min(1, released / jump);
  }
  return recovery / 4 >= 0.4;
}

// At low frame rates a brief blink can appear as several modest changes
// spread over more than 220 ms. Require a sharp onset, continuous tracking
// and a matching recovery. Never extend the window across a missing sample.
function sparseClosure(history: Observation[], after: Observation, threshold: number, reviewedThrough: number) {
  if (after.pitch === undefined) return null;
  let newer = after;
  let sparse = false;
  const rise = Math.max(0.10, threshold * 0.20);
  let low = after.pitch, high = after.pitch;
  for (let i = history.length - 1; i >= 0; i--) {
    const sample = history[i];
    const dt = newer.time - sample.time;
    if (after.time - sample.time > 550 || sample.time < reviewedThrough ||
        newer.previousTime !== sample.time || dt < 12 || dt > 150 ||
        sample.pitch === undefined) break;
    low = Math.min(low, sample.pitch);
    high = Math.max(high, sample.pitch);
    if (high - low > 0.05) break;
    sparse ||= dt >= 65;
    // One eye can start closing slightly earlier. Both must move, with
    // a sharp combined change to reject a slow squint.
    if (sparse && newer !== after &&
        newer.scores[0] + newer.scores[1] - sample.scores[0] - sample.scores[1] >= 2 * rise &&
        sample.gaps.every((gap, eye) =>
          gap >= 0.08 && after.gaps[eye] >= gap * 0.82 &&
          gap - newer.gaps[eye] >= Math.max(0.012, gap * 0.05) &&
          newer.scores[eye] - sample.scores[eye] >= rise * 0.4)) {
      // The strongest sample can follow the onset. Measure recovery as a
      // fraction of that change, even when the next blink starts early.
      for (let j = i + 1; j < history.length; j++) {
        const dip = history[j];
        if (dip.time - sample.time > 350) break;
        if (recoveredFromDip(sample, dip, after, rise, threshold)) {
          return { time: dip.time, before: sample.time, strong: false };
        }
      }
    }
    newer = sample;
  }
  return null;
}

// Learn the usual gap from the upper quartile and the resting closure score
// from the median. A few closed frames shouldn't set either baseline.
function eyeReference(samples: Observation[]) {
  if (samples.length < 3) return;
  // After a tilt, three consistent views of visible eyelids can establish
  // a reference before the longer history fills. Reject a moving head.
  const first = samples[0], last = samples[samples.length - 1];
  const settling = samples.length < 6 || last.time - first.time < 85;
  if (settling) {
    // Keep the initial reference through the first blink. Including that
    // dip here would make the next open frame look like a new closure.
    samples = samples.slice(0, 3);
    const angle = first.pitch;
    if (angle === undefined || samples[2].time - first.time < 30 ||
        samples.some((s, i) => (i > 0 && s.previousTime !== samples[i - 1].time) ||
          s.pitch === undefined || Math.abs(s.pitch - angle) > 0.035 ||
          s.gaps.some((gap, eye) => Math.abs(gap - first.gaps[eye]) > first.gaps[eye] * 0.12 ||
            Math.abs(s.scores[eye] - first.scores[eye]) > 0.07))) return;
  }
  const percentile = (key: "gaps" | "scores", eye: number, fraction: number) => {
    const values = samples.map(s => s[key][eye]).sort((a, b) => a - b);
    return values[Math.floor(values.length * fraction)];
  };
  const a = percentile("gaps", 0, 0.75), b = percentile("gaps", 1, 0.75);
  const small = Math.min(a, b) < 0.08;
  if (Math.min(a, b) < minRestGap) return;
  // When landmarks are very close, don't rely on an unstable resting gap.
  if (small && (percentile("gaps", 0, 0.5) < a * 0.9 || percentile("gaps", 1, 0.5) < b * 0.9)) return;
  const rest: Gaps = [percentile("scores", 0, 0.5), percentile("scores", 1, 0.5)];
  return { a, b, rest, small, settling };
}

export class BlinkCounter {
  total = 0;
  lastDecision = "Waiting for a closure";
  private armed = false;
  private closedAt: number | null = null;
  private lastSample = -Infinity;
  private lastBlink = -Infinity;
  private reviewedThrough = -Infinity;
  private blinks: number[] = [];
  private threshold = 0.55;
  private history: Observation[] = [];
  private referencePitch?: number;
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
    this.referencePitch = undefined;
    this.leftAt = this.rightAt = -Infinity;
    this.geometryConfirmed = false;
    this.strongClosure = false;
  }

  update(left: number | null, right: number | null, now: number, gaps?: Gaps, wallTime = now, pitch?: number) {
    if (now - this.lastSample > 250 || now <= this.lastSample) this.resetSequence();
    if (now < this.lastSample) this.reviewedThrough = this.lastBlink = -Infinity;
    const previousTime = this.lastSample;
    this.lastSample = now;
    if (left === null || right === null || !Number.isFinite(left) || !Number.isFinite(right)) {
      this.lastDecision = "Tracking interrupted";
      this.resetSequence();
      return;
    }
    if (pitch !== undefined && Number.isFinite(pitch)) {
      // Relearn after about six degrees of tilt. Compare with the original
      // angle so a gradual nod also cancels a pending closure.
      if (this.referencePitch !== undefined && Math.abs(pitch - this.referencePitch) >= 0.10) {
        this.resetSequence();
        this.lastDecision = "Learning eye opening at the new head angle";
      }
      this.referencePitch ??= pitch;
    }
    this.history = this.history.filter(sample => now - sample.time <= 3000);
    // Keep a held closure from becoming its own reopening reference.
    const start = this.closedAt;
    const reference = start !== null && now - start <= 650
      ? this.history.filter(sample => sample.time < start) : this.history;
    const current: Observation | undefined = gaps ? { time: now, previousTime, gaps, scores: [left, right], pitch } : undefined;
    let narrow = false;
    let restored = false;
    let partial = false;
    let elevated: Gaps | undefined;
    const baseline = gaps ? eyeReference(reference) : undefined;
    if (gaps && baseline) {
      const { a, b, rest } = baseline;
      // Partly open eyes can exceed the normal threshold even at rest.
      // Leave enough headroom for a further rise in both scores.
      const peakRest = Math.max(...rest);
      if ((baseline.small || peakRest >= this.threshold - 0.04) && peakRest <= 0.92) elevated = rest;
      if (baseline.settling && this.closedAt === null && !this.armed && peakRest <= 0.92) {
        this.armed = true;
        this.leftAt = this.rightAt = -Infinity;
      }
      const limit = 0.76 - this.threshold * 0.4;
      narrow = gaps[0] < a * limit && gaps[1] < b * limit;
      restored = gaps[0] >= a * 0.82 && gaps[1] >= b * 0.82;
      if (!narrow && gaps[0] < a * (limit + 0.11) && gaps[1] < b * (limit + 0.11)) {
        const rise = Math.max(baseline.small ? 0.16 : 0.07, this.threshold * 0.32);
        partial = left - rest[0] >= rise && right - rest[1] >= rise;
      }
    }
    // Allow the two eyes to peak on adjacent frames. A weaker score needs
    // matching eyelid movement in both eyes.
    // Near the top of the score range there is little room for a rise.
    // Accept a smaller rise only with a deep bilateral narrowing.
    const highRest = elevated !== undefined && Math.max(...elevated) > 0.85;
    const rise = Math.max(baseline?.small ? 0.16 : 0.08, this.threshold * 0.22);
    const requiredRise = (rest: number) => highRest && narrow
      ? Math.min(rise, Math.max(0.06, (1 - rest) * 0.6)) : rise;
    const leftRise = !elevated || left >= elevated[0] + requiredRise(elevated[0]);
    const rightRise = !elevated || right >= elevated[1] + requiredRise(elevated[1]);
    if (left >= this.threshold && leftRise) this.leftAt = now;
    if (right >= this.threshold && rightRise) this.rightAt = now;
    const paired = now - this.leftAt <= 65 && now - this.rightAt <= 65;
    const supported = narrow && leftRise && rightRise && Math.min(left, right) >= this.threshold * 0.4;
    const reopen = Math.min(0.3, this.threshold * 0.6);
    const resting = elevated && left <= elevated[0] + 0.05 && right <= elevated[1] + 0.05;
    let open = !narrow && !partial && ((left < reopen && right < reopen) ||
      (restored && (Math.max(left, right) < this.threshold || resting)));
    const closed = (paired && !highRest && (!elevated || !restored)) || supported || partial;
    if (this.closedAt !== null && narrow) this.geometryConfirmed = true;
    let distinctRepeat = false;
    if (current) {
      const recovered = baseline && current.gaps[0] >= baseline.a * 0.65 && current.gaps[1] >= baseline.b * 0.65;
      // A tilt may leave too few pre-blink samples for a full baseline.
      // The sparse check compares directly against the frame before closure.
      const checkSparse = !narrow && !partial && Math.max(left, right) < 0.3;
      if ((this.armed || this.closedAt !== null) && (baseline || Math.min(...current.gaps) >= 0.08)) {
        let dip = open || recovered
          ? fastClosure(this.history, current, this.threshold, this.reviewedThrough) : null;
        if (!open && !dip?.strong) dip = null;
        if (!dip && checkSparse) {
          dip = sparseClosure(this.history, current, this.threshold, this.reviewedThrough);
        }
        if (dip) {
          open = true;
          this.closedAt ??= dip.time;
          this.geometryConfirmed = true;
          // A second blink inside the usual cooldown needs a separate open
          // interval followed by a fresh bilateral dip and recovery.
          distinctRepeat = now - this.lastBlink >= 120 &&
            (dip.before - this.lastBlink >= 40 || (dip.strong && dip.time - this.lastBlink >= 60));
        }
      }
      this.history.push(current);
    }
    if (open) {
      if (this.closedAt !== null) {
        const duration = now - this.closedAt;
        // A 60 fps camera may capture just one closed frame (~17 ms).
        const minimum = this.geometryConfirmed || this.strongClosure ? 12 : 25;
        // Consume cooldown rejections so a bounce cannot count late, but
        // let the next frame confirm a brief, partial reopening.
        if (duration >= minimum) this.reviewedThrough = now;
        if (duration < minimum) this.lastDecision = "Closure too brief";
        else if (duration > 650) this.lastDecision = "Closure too long";
        else if (now - this.lastBlink < 200 && !distinctRepeat) this.lastDecision = "Too close to previous count";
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
