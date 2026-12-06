type Point = { x: number; y: number };
type Region = { x: number; y: number; w: number; h: number };
const centre = { x: 0.3, y: 0.2, w: 0.4, h: 0.5 };

// Measure the eye area so a bright window behind the user has less influence.
export function eyeRegion(face?: Point[]): Region {
  const a = face?.[33], b = face?.[263];
  if (!a || !b) return centre;
  const w = Math.min(0.8, Math.max(0.08, Math.abs(a.x - b.x) * 1.15));
  const h = w * 0.65;
  return {
    x: Math.max(0, Math.min(1 - w, (a.x + b.x - w) / 2)),
    y: Math.max(0, Math.min(1 - h, (a.y + b.y - h) / 2)),
    w, h,
  };
}

export function medianBrightness(pixels: Uint8ClampedArray) {
  const values: number[] = [];
  for (let i = 0; i < pixels.length; i += 4) {
    values.push(0.213 * pixels[i] + 0.715 * pixels[i + 1] + 0.072 * pixels[i + 2]);
  }
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)] ?? 0;
}

// Provisional image brightness thresholds, on a 0–255 scale.
export function lightSettings(level: number) {
  return {
    tooDark: level < 13,
    gain: Math.min(2.4, Math.max(1, 85 / Math.max(1, level))),
  };
}

export function createLightAdjuster() {
  const probe = document.createElement("canvas");
  probe.width = 32;
  probe.height = 24;
  const meter = probe.getContext("2d", { willReadFrequently: true });
  const adjusted = document.createElement("canvas");
  const context = adjusted.getContext("2d");
  let region = centre;
  let lastFace = -Infinity;
  let lastCheck = -Infinity;
  let brightness: number | undefined;
  return {
    track(face: Point[] | undefined, now: number) {
      if (face) {
        region = eyeRegion(face);
        lastFace = now;
      } else if (now - lastFace > 1000) region = centre;
    },
feat: enable background blink monitoring across pages and while minimized    prepare(video: HTMLVideoElement | HTMLCanvasElement, now: number) {
      const w = "videoWidth" in video ? video.videoWidth : video.width;
      const h = "videoHeight" in video ? video.videoHeight : video.height;
      if (meter && now - lastCheck >= 350) {
        lastCheck = now;
        meter.drawImage(video, region.x*w, region.y*h, region.w*w, region.h*h, 0, 0, 32, 24);
        const level = medianBrightness(meter.getImageData(0, 0, 32, 24).data);
        brightness = brightness === undefined ? level : 0.4 * brightness + 0.6 * level;
      }
      const { gain, tooDark } = lightSettings(brightness ?? 255);
      if (!context || gain <= 1.05 || !("filter" in context)) {
        return { input: video, gain: 1, tooDark };
      }
      if (adjusted.width !== w) adjusted.width = w;
      if (adjusted.height !== h) adjusted.height = h;
      context.filter = `brightness(${gain})`;
      context.drawImage(video, 0, 0, w, h);
      return { input: adjusted, gain, tooDark };
    },
  };
}
