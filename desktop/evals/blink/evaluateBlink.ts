import { BlinkCounter } from "../../src/lib/blinkCounter.ts";
import { loadBlinkModel, readEyes } from "../../src/lib/blinkVision.ts";
import { createLightAdjuster } from "../../src/lib/lowLight.ts";
import { FaceSearch } from "../../src/lib/watchCamera.ts";
import type { Sample } from "../schemas/dataset.ts";
import { assess, targets } from "../config/thresholds.ts";
import { replay } from "../runners/videoRunner.ts";
import { scoreBlink } from "./scoreBlink.ts";

export interface Settings {
  threshold: number;
  toleranceMs: number;
  denoise?: boolean;
}

export function validateSettings(settings: Settings) {
  if (!(settings.threshold >= 0.25 && settings.threshold <= 0.8)) throw new Error("Threshold must be 0.25–0.80.");
  if (!Number.isFinite(settings.toleranceMs) || settings.toleranceMs < 0) throw new Error("Invalid tolerance.");
}

// Each clip gets a fresh counter and face-search state. No reminders, storage or webcam.
export function createSession(threshold: number) {
  const counter = new BlinkCounter();
  counter.setThreshold(threshold);
  const search = new FaceSearch();
  const detectedMs: number[] = [];
  let calls = 0, tracked = 0, dark = 0;
  return {
    process(ms: number, infer: () => ReturnType<typeof readEyes> & { tooDark: boolean }) {
      if (!search.shouldProcess(ms, false)) return;
      const eyes = infer();
      calls++;
      search.observe(ms, !!eyes.face);
      if (eyes.tooDark) dark++;
      const before = counter.total;
      if (eyes.usable) {
        tracked++;
        counter.update(eyes.left, eyes.right, ms, eyes.gaps, ms, eyes.pitch);
      } else {
        counter.update(null, null, ms);
      }
      if (counter.total > before) detectedMs.push(ms);
    },
    snapshot: () => ({ calls, tracked, dark, detectedMs: [...detectedMs] }),
  };
}

export async function evaluateBlink(file: File, sample: Sample, settings: Settings,
  signal: AbortSignal, progress: (fraction: number) => void) {
  validateSettings(settings);
  if (!sample.blinks || sample.role !== "evaluation") throw new Error("Missing reviewed blink labels.");
  signal.throwIfAborted();
  const lighting = createLightAdjuster();
  const model = await loadBlinkModel("/", () => signal.aborted);
  if (!model) throw signal.reason;
  try {
    const session = createSession(settings.threshold);
    let denoisedFrames = 0;
    const video = await replay(file, sample, signal, (image, ms) => {
      session.process(ms, () => {
        const light = lighting.prepare(image, ms, settings.denoise);
        if (light.correction === "denoised") denoisedFrames++;
        const result = model.detectForVideo(light.input, ms);
        const eyes = readEyes(result, image.videoWidth, image.videoHeight, light.tooDark);
        lighting.track(eyes.face, ms);
        return { ...eyes, tooDark: light.tooDark };
      });
    }, progress);
    signal.throwIfAborted();
    const tracking = { ...session.snapshot(), denoisedFrames };
    const score = scoreBlink(sample, tracking.detectedMs, settings.toleranceMs);
    return {
      sample, settings, video, tracking, score,
      goals: {
        precision: assess(score.precision, targets.blinkPrecision),
        recall: assess(score.recall, targets.blinkRecall),
        f1: assess(score.f1, targets.blinkF1),
      },
    };
  } finally {
    lighting.dispose();
    model.close();
  }
}

export type BlinkResult = Awaited<ReturnType<typeof evaluateBlink>>;
