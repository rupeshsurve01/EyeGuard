import { validateDataset, type Interval, type Sample } from "../schemas/dataset.ts";
import { replayPlan } from "../runners/videoRunner.ts";

export function findSample(data: unknown, fileName: string, durationMs: number) {
  const dataset = validateDataset(data);
  const matches = dataset.samples.filter(s => s.video.split("/").pop() === fileName);
  if (matches.length !== 1) throw new Error("Expected one matching video filename in the manifest.");
  const sample = matches[0];
  if (sample.role !== "evaluation" || !sample.blinks) throw new Error("This clip has no reviewed blink track.");
  replayPlan(sample, durationMs);
  return { dataset, sample };
}

export function addBlink(blinks: Interval[], startMs: number, endMs: number) {
  if (endMs <= startMs) throw new Error("Move forward to the first frame with open eyes.");
  if (blinks.some(b => startMs < b.endMs && endMs > b.startMs)) {
    throw new Error("That closure overlaps an existing blink.");
  }
  return [...blinks, { startMs, endMs }].sort((a, b) => a.startMs - b.startMs);
}

export function newSample(fileName: string, durationMs: number): Sample {
  return {
    id: "clip-01", participantId: "P01", cameraId: "C01", split: "development",
    role: "evaluation", video: fileName, durationMs, fps: 30,
    lighting: "normal", glasses: false, blinks: [],
  };
}
