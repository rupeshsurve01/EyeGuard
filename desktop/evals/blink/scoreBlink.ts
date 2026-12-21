import type { Sample } from "../schemas/dataset.ts";
import { matchEvents } from "../metrics/eventMatching.ts";
import { classification, errorStats } from "../metrics/scores.ts";

// Inputs are validated annotations and counter increments on the same video clock.
export function scoreBlink(sample: Sample, detectedMs: readonly number[], toleranceMs?: number) {
  if (sample.role !== "evaluation" || !sample.blinks) {
    throw new Error("Expected a reviewed blink track on an evaluation clip");
  }
  if (detectedMs.some(time => time > sample.durationMs)) throw new Error("Detection outside clip");
  const actualMs = sample.blinks.map(blink => blink.endMs);
  const events = matchEvents(actualMs, detectedMs, toleranceMs);
  const metrics = classification(events.pairs.length, events.extraMs.length, events.missedMs.length);
  const countError = detectedMs.length - actualMs.length;
  const minutes = sample.durationMs / 60_000;
  return {
    ...events, ...metrics,
    countError,
    absoluteCountError: Math.abs(countError),
    actualPerMinute: actualMs.length / minutes,
    detectedPerMinute: detectedMs.length / minutes,
    absoluteRateError: Math.abs(countError) / minutes,
    timingMs: errorStats(events.pairs.map(pair => pair.offsetMs)),
  };
}
