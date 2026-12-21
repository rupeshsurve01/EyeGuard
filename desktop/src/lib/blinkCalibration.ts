type Pair = [number, number];
type Sample = { time: number; scores: Pair; pitch?: number };
type Profile = { rest: Pair; span: Pair; pitch?: number };
const duration = 12_000;

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

// Estimate each eye separately. Require several distinct rises and returns
// to baseline so a sustained squint or one noisy frame cannot set a profile.
function fit(samples: Sample[]): Profile | null {
  if (samples.length < 60 || samples[samples.length - 1].time - samples[0].time < 9000) return null;
  const rest: Pair = [median(samples.map(s => s.scores[0])), median(samples.map(s => s.scores[1]))];
  const noise = rest.map((base, i) =>
    median(samples.map(s => Math.abs(s.scores[i] - base))));
  const peaks: Pair[] = [];
  let start = -1;
  let previous = -Infinity;
  let ready = false;
  let peak: Pair = [0, 0];
  let peakTime: Pair = [0, 0];
  for (const { time, scores } of samples) {
    if (time - previous > 250) {
      ready = false;
      start = -1;
    }
    previous = time;
    const rise: Pair = [scores[0] - rest[0], scores[1] - rest[1]];
    if (rise.every((v, i) => v < Math.max(0.04, 2 * noise[i]))) {
      if (start >= 0 && time - start <= 650 && Math.abs(peakTime[0] - peakTime[1]) <= 65 &&
          peak.every((v, i) => v >= Math.max(0.12, 6 * noise[i]))) peaks.push(peak);
      ready = true;
      start = -1;
    } else if (ready) {
      if (start < 0) {
        start = time;
        peak = [0, 0];
        peakTime = [time, time];
      }
      if (rise[0] > peak[0]) peakTime[0] = time;
      if (rise[1] > peak[1]) peakTime[1] = time;
      peak = [Math.max(peak[0], rise[0]), Math.max(peak[1], rise[1])];
    }
  }
  if (peaks.length < 3) return null;
  // Limit amplification when the camera sees only a weak signal.
  const span: Pair = [Math.max(0.30, median(peaks.map(p => p[0]))),
                      Math.max(0.30, median(peaks.map(p => p[1])))];
  const angles = samples.map(s => s.pitch).filter((angle): angle is number =>
    angle !== undefined && Number.isFinite(angle));
  return { rest, span, pitch: angles.length ? median(angles) : undefined };
}

export class BlinkCalibration {
  private profile: Profile | null = null;
  private tilted = false;
  private started: number | null = null;
  private samples: Sample[] = [];
  message = "";

  get active() { return this.started !== null; }
  get calibrated() { return this.profile !== null; }
  get applyingProfile() { return this.calibrated && !this.tilted; }

  start(now: number) {
    this.started = now;
    this.samples = [];
    this.message = "Look ahead and blink naturally about five times.";
  }

  cancel(message = "") {
    this.started = null;
    this.samples = [];
    this.message = message;
  }

  reset() {
    this.cancel();
    this.profile = null;
    this.tilted = false;
  }

  collect(now: number, scores: Pair | null, pitch?: number) {
    if (this.started === null) return;
    if (scores && scores.every(Number.isFinite)) this.samples.push({ time: now, scores, pitch });
    const remaining = duration - (now - this.started);
    if (remaining > 0) {
      this.message = `Blink naturally about five times in total. ${Math.ceil(remaining / 1000)} seconds left.`;
      return;
    }
    const profile = fit(this.samples);
    if (profile) {
      this.profile = profile;
      this.tilted = false;
    }
    this.cancel(profile ? "Calibration complete for this camera session."
      : "Too few clear blinks. Previous settings kept. Try again with light facing you.");
  }

  adjust(left: number, right: number, pitch?: number): Pair {
    const profile = this.profile;
    if (!profile) return [left, right];
    // A profile fitted while facing forward can clamp both open and closed
    // scores to 1 after a tilt. Keep the raw range until near the fitted pose.
    if (profile.pitch !== undefined && pitch !== undefined && Number.isFinite(pitch)) {
      const change = Math.abs(pitch - profile.pitch);
      if (change >= 0.10) this.tilted = true;
      else if (change <= 0.06) this.tilted = false;
    }
    if (this.tilted) return [left, right];
    const scale = (score: number, i: number) =>
      Math.max(0, Math.min(1, (score - profile.rest[i]) / profile.span[i]));
    return [scale(left, 0), scale(right, 1)];
  }
}
