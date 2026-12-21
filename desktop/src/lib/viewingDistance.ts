// Pinhole estimate using a population-average iris diameter. This is not
// a depth-sensor measurement. FOV must describe the actual uncropped stream.
export const DEFAULT_HORIZONTAL_FOV = 70;
// Numerical bounds, not a validated camera operating range or health guidance.
export const MIN_DISTANCE_CM = 5;
export const MAX_DISTANCE_CM = 150;
// Visual guide for the displayed estimate. Reminder limits are personalised separately.
export const distanceBands = [
  { start: 0, tone: "red", label: "Very close" },
  { start: 25, tone: "orange", label: "Too close" },
  { start: 40, tone: "yellow", label: "Slightly close" },
  { start: 50, tone: "green", label: "Recommended range" },
  { start: 70, exclusive: true, tone: "mint", label: "Generally acceptable" },
  { start: 100, exclusive: true, tone: "neutral", label: "Beyond the guide" },
] as const;

export function distanceIndicator(cm: number | null) {
  if (cm === null || !Number.isFinite(cm) || cm < MIN_DISTANCE_CM || cm > MAX_DISTANCE_CM)
    return null;
  let band: typeof distanceBands[number] = distanceBands[0];
  for (const next of distanceBands) {
    if (cm < next.start || ("exclusive" in next && cm === next.start)) break;
    band = next;
  }
  return { ...band, cm, position: cm / MAX_DISTANCE_CM * 100 };
}
export type DistanceReading = { cm: number | null; estimateCm?: number; message: string; reason?: "blink"; cornerSpan?: number };
type Point = { x: number; y: number };
type Input = {
  face?: Point[]; matrix?: number[]; width: number; height: number;
  left: number | null; right: number | null; usable: boolean; fov: number; tooDark?: boolean;
};
export function estimateDistance(input: Input): DistanceReading {
  const unavailable = (message: string): DistanceReading => ({ cm: null, message });
  const { face, matrix, width, height, left, right, usable, fov } = input;
  if (input.tooDark) return unavailable("Too dark for a distance reading. Add light in front of you.");
  if (!face) return unavailable("Face tracking lost. Move back until your face is visible.");
  if (!usable) return unavailable("Eye tracking unavailable. Keep both eyes clearly visible.");
  if (![width, height, fov].every(Number.isFinite) || !(width > 0 && height > 0 && fov >= 30 && fov <= 110)) return unavailable("Check camera settings");
  if (!matrix || matrix.length !== 16 || !matrix.every(Number.isFinite)) return unavailable("Waiting for face position");
  // Horizontal iris diameter is affected by turning sideways. Looking down
  // at a laptop is rotation around the horizontal axis and should not trigger
  // the same strict rejection. Keep a broader limit for extreme up/down tilt.
  const axis = Math.hypot(matrix[8], matrix[9], matrix[10]);
  const horizontalAxis = Math.hypot(matrix[0], matrix[1], matrix[2]);
  if (!axis || !horizontalAxis || Math.abs(matrix[8]) / axis > 0.39 ||
    Math.hypot(matrix[0], matrix[1]) / horizontalAxis < 0.92)
    return unavailable("Turn toward the camera for a reading");
  if (Math.abs(matrix[10]) / axis < 0.7)
    return unavailable("Lift or lower your head toward the camera");
  if (left === null || right === null || !Number.isFinite(left + right)) return unavailable("Waiting for eye tracking");
  if (Math.max(left, right) > 0.35)
    return { cm: null, message: "Waiting for open eyes", reason: "blink" };
  const ids = [469, 471, 474, 476];
  const p = ids.map(id => face[id]);
  if (p.some(v => !v || !Number.isFinite(v.x + v.y) || v.x <= 0.01 || v.x >= 0.99 || v.y <= 0.01 || v.y >= 0.99))
    return unavailable("Eyes are cropped. Move back until both eyes are fully visible.");
  const diameter = (a: Point, b: Point) => Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
  const a = diameter(p[0], p[1]), b = diameter(p[2], p[3]);
  if (Math.min(a, b) < 6 || Math.max(a, b) / Math.min(a, b) > 1.3)
    return unavailable("Iris detail is unclear");
  const focalPixels = width / (2 * Math.tan(fov * Math.PI / 360));
  const cm = focalPixels * 1.17 / ((a + b) / 2);
  if (!Number.isFinite(cm)) return unavailable("Distance unavailable");
  if (cm < MIN_DISTANCE_CM) return unavailable("Below the estimate range. Move slightly farther from the camera.");
  if (cm > MAX_DISTANCE_CM) return unavailable("Beyond the estimate range");
  // Outer eye corners move much less than the iris edges when the user
  // squints or changes gaze. Correct mild sideways rotation before comparing.
  const corners = [face[33], face[263]];
  const visible = corners.every(v => v && v.x > 0 && v.x < 1 && v.y > 0 && v.y < 1);
  const projection = Math.hypot(matrix[0], matrix[1]) / horizontalAxis;
  const span = visible ? diameter(corners[0], corners[1]) / projection : 0;
  return span >= 20
    ? { cm, message: "Approximate camera distance", cornerSpan: span }
    : { cm, message: "Iris-only estimate. Keep both eye corners visible for better stability." };
}

// Short-lived reasons only. No frames, facial coordinates or history are saved.
export class DistanceChecks {
  private events: { at: number; message: string }[] = [];
  reset() { this.events = []; }
  update(reading: DistanceReading, now: number): string[] {
    this.events = this.events.filter(event => now - event.at < 5000 && event.at <= now);
    if (reading.cm === null)
      this.events.push({ at: now, message: reading.message });
    const counts = new Map<string, number>();
    for (const event of this.events) counts.set(event.message, (counts.get(event.message) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([message]) => message);
  }
}

export class DistanceSmoother {
  // Learn the person's scale once from several open-eye frames. After that,
  // changing iris width alone must not look like movement toward the camera.
  private scaleSamples: { at: number; value: number }[] = [];
  private scale: number | null = null;
  private lastCorners = -Infinity;
  private samples: { at: number; cm: number }[] = [];
  private displayed: number | null = null;
  private displayStep = 5;
  private lastValid = -Infinity;
  private lastUpdate = -Infinity;
  reset() {
    this.scale = null;
    this.scaleSamples = [];
    this.lastCorners = -Infinity;
    this.clearDisplay();
  }
  private clearDisplay() {
    this.samples = [];
    this.displayed = null;
    this.displayStep = 5;
    this.lastValid = this.lastUpdate = -Infinity;
  }
  update(reading: DistanceReading, now: number): DistanceReading {
    if (!Number.isFinite(now)) { this.reset(); return { cm: null, message: "Waiting for camera frames" }; }
    if (now <= this.lastUpdate || now - this.lastUpdate > 750) this.reset();
    this.lastUpdate = now;
    if (reading.cm === null) {
      // Keep the last good number through a short blink, never through face
      // loss, darkness or a head turn. Do not refresh its age while holding.
      if (reading.reason === "blink" && this.displayed !== null && now - this.lastValid <= 400)
        return { cm: this.displayed, message: "Last estimate · blinking" };
      // A blink during startup should not throw away the open-eye samples we
      // already collected. Still show no number until warmup is complete.
      if (reading.reason === "blink" && now - this.lastValid <= 400) return reading;
      // Hide the number immediately, but keep the session scale through a
      // brief glance away. A longer interruption requires a fresh reference.
      if (now - this.lastCorners > 2000) this.reset();
      else {
        this.clearDisplay();
        this.lastUpdate = now;
      }
      return reading;
    }
    if (!Number.isFinite(reading.cm) || reading.cm < MIN_DISTANCE_CM || reading.cm > MAX_DISTANCE_CM) {
      this.reset();
      return { cm: null, message: "Waiting for a usable estimate" };
    }
    let cm = reading.cm;
    const span = reading.cornerSpan;
    if (now - this.lastCorners > 2000) {
      this.scale = null;
      this.scaleSamples = [];
    }
    if (span !== undefined && Number.isFinite(span) && span >= 20) {
      this.lastCorners = now;
      if (this.scale === null) {
        this.scaleSamples = this.scaleSamples.filter(s => now - s.at <= 1500);
        this.scaleSamples.push({ at: now, value: cm * span });
        if (this.scaleSamples.length >= 5 && now - this.scaleSamples[0].at >= 500) {
          const values = this.scaleSamples.map(s => s.value).sort((a, b) => a - b);
          this.scale = values[Math.floor(values.length / 2)];
          this.scaleSamples = [];
        }
      }
      if (this.scale !== null) cm = this.scale / span;
    }
    if (cm < MIN_DISTANCE_CM || cm > MAX_DISTANCE_CM) {
      this.clearDisplay();
      this.lastUpdate = now;
      return { cm: null, message: "Outside the camera estimate range" };
    }
    this.lastValid = now;
    this.samples = this.samples.filter(s => now - s.at <= 700);
    this.samples.push({ at: now, cm });
    if (this.samples.length < 3 || now - this.samples[0].at < 200)
      return { cm: null, message: "Stabilising estimate" };
    const sorted = this.samples.map(s => s.cm).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    // Smaller increments at close range prevent distinct positions from all
    // displaying 20 cm. Display precision does not establish measurement accuracy.
    const step = median < 25 ? 1 : 5;
    // Keep a margin beyond the rounding boundary to avoid flickering values.
    if (this.displayed === null || this.displayStep !== step || Math.abs(median - this.displayed) >= step * 0.7)
      this.displayed = Math.round(median / step) * step;
    this.displayStep = step;
    return { cm: this.displayed, estimateCm: median, message: reading.message };
  }
}
