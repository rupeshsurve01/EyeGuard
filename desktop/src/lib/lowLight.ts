import { createGammaFilter } from "./gammaFilter.ts";
import { releaseCanvas } from "./watchCamera.ts";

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

// Provisional image brightness thresholds, on a 0-255 scale. Solve
// (level / 255) ** gamma = target / 255 for the measured midtone.
const target = 85;
const maxGain = 2.4;
const minBrightness = 13;
export function lightSettings(level: number) {
  const gain = Math.min(maxGain, Math.max(1, target / Math.max(1, level)));
  const tooDark = level < minBrightness;
  if (tooDark || gain <= 1.05) return { tooDark, gain: 1, gamma: 1 };
  return {
    tooDark, gain,
    gamma: Math.log(level * gain / 255) / Math.log(level / 255),
  };
}

export function createLightAdjuster() {
  const probe = document.createElement("canvas");
  probe.width = 32;
  probe.height = 24;
  const meter = probe.getContext("2d", { willReadFrequently: true });
  let filter: ReturnType<typeof createGammaFilter> | undefined;
  let fallback: CanvasRenderingContext2D | null | undefined;
  let region = centre;
  let lastFace = -Infinity;
  let lastCheck = -Infinity;
  let lastCorrection = -Infinity;
  let brightness: number | undefined;
  let settings = lightSettings(255);
  function releaseCorrection() {
    filter?.dispose();
    // Keep a failed WebGL probe cached for the rest of this camera session.
    if (filter) filter = undefined;
    if (fallback) releaseCanvas(fallback.canvas);
    fallback = undefined;
  }
  return {
    dispose() {
      releaseCorrection();
      releaseCanvas(probe);
    },
    track(face: Point[] | undefined, now: number) {
      if (face) {
        region = eyeRegion(face);
        lastFace = now;
      } else if (now - lastFace > 1000) region = centre;
    },
    prepare(video: HTMLVideoElement | HTMLCanvasElement, now: number, denoise = false) {
      const w = "videoWidth" in video ? video.videoWidth : video.width;
      const h = "videoHeight" in video ? video.videoHeight : video.height;
      if (meter && now - lastCheck >= 350) {
        lastCheck = now;
        meter.drawImage(video, region.x*w, region.y*h, region.w*w, region.h*h, 0, 0, 32, 24);
        const level = medianBrightness(meter.getImageData(0, 0, 32, 24).data);
        // Pause on the first near-black reading. Never judge usability from
        // enhanced pixels or let an earlier bright frame mask darkness.
        brightness = brightness === undefined || settings.tooDark || level < minBrightness
          ? level : 0.4 * brightness + 0.6 * level;
        settings = lightSettings(brightness);
      }
      const { gain, gamma, tooDark } = settings;
      if (gamma === 1) {
        // Avoid reallocating during short brightness changes.
        if ((filter || fallback) && now - lastCorrection >= 10_000) releaseCorrection();
        return { input: video, tooDark, correction: "none" } as const;
      }
      lastCorrection = now;
      try {
        if (filter === undefined) filter = createGammaFilter();
        const output = filter?.draw(video, w, h, gamma, maxGain, denoise);
        if (output) return { input: output.canvas, tooDark, correction: output.denoised ? "denoised" : "gamma" } as const;
      } catch {
        // A graphics driver failure should not stop monitoring.
      }
      if (filter !== null) {
        releaseCorrection();
        filter = null;
      }
      if (fallback === undefined) fallback = document.createElement("canvas").getContext("2d");
      if (!fallback || !("filter" in fallback)) return { input: video, tooDark, correction: "none" } as const;
      const adjusted = fallback.canvas;
      if (adjusted.width !== w) adjusted.width = w;
      if (adjusted.height !== h) adjusted.height = h;
      fallback.filter = `brightness(${gain})`;
      fallback.drawImage(video, 0, 0, w, h);
      return { input: adjusted, tooDark, correction: "brightness" } as const;
    },
  };
}
