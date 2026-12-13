import assert from "node:assert/strict";
import test from "node:test";
import { BlinkCounter } from "../src/lib/blinkCounter.ts";
import { validateDataset } from "../evals/schemas/dataset.ts";
import { assess, targets } from "../evals/config/thresholds.ts";
import { classification, errorStats } from "../evals/metrics/scores.ts";
import { matchEvents } from "../evals/metrics/eventMatching.ts";
import { scoreBlink } from "../evals/blink/scoreBlink.ts";

// All timestamps and labels below are synthetic fixtures. No videos are loaded.
const clip = {
  id: "synthetic", participantId: "P01", cameraId: "C01", role: "evaluation",
  split: "development", video: "development/fixture.mp4", durationMs: 30_000,
  fps: 29.97, lighting: "normal", glasses: false, conditions: ["fast-blink"],
  blinks: [{ startMs: 900, endMs: 1000 }, { startMs: 1800, endMs: 2000 }],
};
const calibration = {
  ...clip, id: "cal", video: "development/cal.mp4", role: "calibration", blinks: undefined,
};
function dataset(...samples) {
  return validateDataset({ schemaVersion: 1, datasetVersion: "synthetic-v1", samples });
}

test("accepts linked calibration clips and partial distance and presence tracks", () => {
  const sample = {
    ...clip, calibrationId: "cal", horizontalFovDeg: 70,
    distances: [{ startMs: 0, endMs: 3000, cm: 50 }],
    presence: [{ startMs: 0, endMs: 3000, present: true },
      { startMs: 3000, endMs: 5000, present: false }],
  };
  assert.deepEqual(dataset(sample, calibration).samples, [sample, calibration]);
});

test("rejects empty or unsupported manifests and malformed metadata", () => {
  assert.throws(() => dataset(), /non-empty/);
  assert.throws(() => validateDataset({ schemaVersion: 2 }), /schemaVersion/);
  for (const change of [
    { durationMs: 0 }, { fps: NaN }, { fps: -1 }, { glasses: "yes" }, { lighting: null },
    { horizontalFovDeg: 120 }, { split: "train" }, { conditions: [""] }, { personalName: "" },
    { blinks: undefined }, { distances: [{ startMs: 0, endMs: 1, cm: -1 }] },
    { presence: [{ startMs: 0, endMs: 1, present: 1 }] },
  ]) assert.throws(() => dataset({ ...clip, ...change }), /samples\[0\]/);
});

test("rejects repeated IDs, reused clips, URLs and non-local paths", () => {
  assert.throws(() => dataset(clip, clip), /duplicate/);
  assert.throws(() => dataset(clip, { ...calibration, video: clip.video.toUpperCase() }), /reuses/);
  for (const video of ["../a.mp4", "dev/../a.mp4", "/a.mp4", "C:/a.mp4", "https://host/a.mp4", "a.txt"]) {
    assert.throws(() => dataset({ ...clip, video }), /video/);
  }
});

test("calibration cannot use the scored clip, another split, participant or camera", () => {
  const scored = { ...clip, calibrationId: "cal" };
  assert.throws(() => dataset(scored), /separate calibration/);
  assert.throws(() => dataset({ ...clip, calibrationId: clip.id }), /separate calibration/);
  for (const change of [{ split: "held-out" }, { participantId: "P02" }, { cameraId: "C02" }]) {
    assert.throws(() => dataset(scored, { ...calibration, ...change }), /separate calibration/);
  }
});

test("rejects malformed, reversed, overlapping and out-of-clip labels", () => {
  const presence = [{ startMs: 950, endMs: 1100, present: false }];
  assert.throws(() => dataset({ ...clip, presence }), /absence/);
  assert.throws(() => dataset({ ...clip, presence, blinks: [],
    distances: [{ startMs: 0, endMs: 1000, cm: 50 }] }), /absence/);
  for (const [startMs, endMs] of [[0, 0], [999, 1100], [10, 20], [1200, 1100], [1400, 30001], [1100, NaN]]) {
    assert.throws(() => dataset({ ...clip, blinks: [clip.blinks[0], { startMs, endMs }] }), /blinks/);
  }
  assert.throws(() => dataset({ ...clip, blinks: [{ startMs: -1, endMs: 1 }] }), /blinks/);
});

test("equal counts can still hide misses and false detections", () => {
  const result = scoreBlink(clip, [1010, 3000]);
  assert.deepEqual([result.tp, result.fp, result.fn, result.countError], [1, 1, 1, 0]);
  assert.deepEqual([result.precision, result.recall, result.f1], [0.5, 0.5, 0.5]);
  assert.deepEqual(result.extraMs, [3000]);
  assert.deepEqual(result.missedMs, [2000]);
});

test("matching preserves the most pairs even when nearest-first would steal one", () => {
  const result = matchEvents([1000, 1200], [860, 1080]);
  assert.deepEqual(result.pairs.map(p => p.offsetMs), [-140, -120]);
});

test("matching minimises timing error and leaves duplicate detections unmatched", () => {
  const result = matchEvents([1000], [910, 1005, 1005]);
  assert.deepEqual(result.extraMs, [910, 1005]);
  assert.equal(result.pairs[0].offsetMs, 5);
  assert.deepEqual(matchEvents([900, 1000], [990]).missedMs, [900]);
});

test("tolerance is inclusive, configurable and accepts exact matches at zero", () => {
  assert.equal(matchEvents([1000, 2000], [850, 2150]).pairs.length, 2);
  assert.equal(matchEvents([1000], [1150], 149).pairs.length, 0);
  assert.equal(matchEvents([1000], [1000], 0).pairs.length, 1);
  assert.throws(() => matchEvents([], [], -1), /tolerance/);
  assert.throws(() => matchEvents([1, 1], []), /ordered/);
  assert.throws(() => matchEvents([], [1, 0]), /ordered/);
  assert.throws(() => matchEvents([], [NaN]), /ordered/);
  assert.throws(() => scoreBlink(clip, [30001]), /outside/);
});

test("blink count, timing and rate errors use the clip clock", () => {
  const result = scoreBlink(clip, [980]);
  assert.equal(result.countError, -1);
  assert.equal(result.absoluteCountError, 1);
  assert.equal(result.timingMs.bias, -20);
  assert.equal(result.timingMs.mae, 20);
  assert.equal(result.actualPerMinute, 4);
  assert.equal(result.detectedPerMinute, 2);
  assert.equal(result.absoluteRateError, 2);
  assert.equal(result.f1, 2 / 3);
});

test("missing labels and empty tracks never produce a perfect score", () => {
  assert.throws(() => scoreBlink(calibration, []), /reviewed/);
  assert.throws(() => scoreBlink({ ...clip, blinks: undefined }, []), /reviewed/);
  const empty = scoreBlink({ ...clip, blinks: [] }, []);
  assert.deepEqual([empty.precision, empty.recall, empty.f1, empty.timingMs.bias], [null, null, null, null]);
  assert.equal(scoreBlink(clip, []).f1, 0);
  assert.equal(scoreBlink({ ...clip, blinks: [] }, [1]).fp, 1);
});

test("classification distinguishes absent true negatives from zero", () => {
  assert.equal(classification(1, 1, 1).accuracy, null);
  assert.equal(classification(1, 1, 1, 0).accuracy, 1 / 3);
  assert.equal(classification(2, 1, 1, 6).accuracy, 0.8);
  assert.throws(() => classification(-1, 0, 0), /count/);
});

test("error summaries expose dropouts, bias and absolute error", () => {
  assert.deepEqual(errorStats([-3, 4, null]), {
    measured: 2, coverage: 2 / 3, bias: 0.5, mae: 3.5, rmse: Math.sqrt(12.5), maxAbsolute: 4,
  });
  assert.equal(errorStats([null]).coverage, 0);
  assert.equal(errorStats([null]).mae, null);
  assert.throws(() => errorStats([Infinity]), /Invalid/);
});

test("targets are inclusive and unmeasured results do not pass", () => {
  assert.equal(assess(0.95, targets.blinkF1), "pass");
  assert.equal(assess(0.94999, targets.blinkPrecision), "fail");
  assert.equal(assess(5, targets.distanceMaeCm), "pass");
  assert.equal(assess(1, targets.externalCameraBytes), "fail");
  assert.equal(assess(null, targets.externalCameraBytes), "unmeasured");
});

test("production BlinkCounter increments map to reopening timestamps on synthetic frames", () => {
  const counter = new BlinkCounter();
  const detected = [];
  for (const [ms, value] of [[800, 0], [900, 0.9], [1000, 0], [1700, 0], [1800, 0.9], [2000, 0]]) {
    const before = counter.total;
    counter.update(value, value, ms);
    if (counter.total > before) detected.push(ms);
  }
  assert.deepEqual(detected, [1000, 2000]);
  assert.equal(scoreBlink(clip, detected, 0).tp, 2);
});
