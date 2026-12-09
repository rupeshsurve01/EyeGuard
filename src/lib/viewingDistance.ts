// Pinhole estimate using a population-average iris diameter. This is not
// a depth-sensor measurement. FOV must describe the actual uncropped stream.
export const DEFAULT_HORIZONTAL_FOV = 70;
// Numerical bounds, not a validated camera operating range or health guidance.
export const MIN_DISTANCE_CM = 5;
export const MAX_DISTANCE_CM = 150;
export type DistanceReading = { cm: number | null; message: string; reason?: "blink" };
type Point = { x: number; y: number };
type Input = {
  face?: Point[]; matrix?: number[]; width: number; height: number;
  left: number | null; right: number | null; usable: boolean; fov: number;
};
export function estimateDistance(input: Input): DistanceReading {
  const unavailable = (message: string): DistanceReading => ({ cm: null, message });
  const { face, matrix, width, height, left, right, usable, fov } = input;
  if (!usable || !face) return unavailable("Distance unavailable. Keep your face and both eyes visible in good light.");
  if (![width, height, fov].every(Number.isFinite) || !(width > 0 && height > 0 && fov >= 30 && fov <= 110)) return unavailable("Check camera settings");
  if (!matrix || matrix.length !== 16 || !matrix.every(Number.isFinite)) return unavailable("Waiting for face position");
  // The third rotation column is the face's forward axis. Ignore translation.
  const axis = Math.hypot(matrix[8], matrix[9], matrix[10]);
  if (!axis || Math.abs(matrix[10]) / axis < 0.92) return unavailable("Face the camera for a reading");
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
  return { cm, message: "Approximate camera distance" };
}

export class DistanceSmoother {
  private samples: { at: number; cm: number }[] = [];
  private displayed: number | null = null;
  private displayStep = 5;
  private lastValid = -Infinity;
  private lastUpdate = -Infinity;
  reset() {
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
      this.reset();
      return reading;
    }
    if (!Number.isFinite(reading.cm) || reading.cm < MIN_DISTANCE_CM || reading.cm > MAX_DISTANCE_CM) {
      this.reset();
      return { cm: null, message: "Waiting for a usable estimate" };
    }
    this.lastValid = now;
    this.samples = this.samples.filter(s => now - s.at <= 700);
    this.samples.push({ at: now, cm: reading.cm });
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
    return { cm: this.displayed, message: reading.message };
  }
}
