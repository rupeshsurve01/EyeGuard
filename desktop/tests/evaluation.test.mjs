import assert from "node:assert/strict";
import test from "node:test";
import { BlinkCounter, EYE_POINTS } from "../src/lib/blinkCounter.ts";
import { validateDataset } from "../evals/schemas/dataset.ts";
import { assess, targets } from "../evals/config/thresholds.ts";
import { classification, errorStats } from "../evals/metrics/scores.ts";
import { matchEvents } from "../evals/metrics/eventMatching.ts";
import { scoreBlink } from "../evals/blink/scoreBlink.ts";
import { readEyes } from "../src/lib/blinkVision.ts";
import { createSession, evaluateBlink, validateSettings } from "../evals/blink/evaluateBlink.ts";
import { addBlink, findSample, newSample } from "../evals/blink/annotations.ts";
import { frameTime, replayPlan, seekAdjacentFrame, stepFrame } from "../evals/runners/videoRunner.ts";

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

// Simulate only the model output. Scoring, search and detection run their real code.
function infer(value, tooDark = false) {
  return () => {
    const result = {
      faceLandmarks: value === null ? [] : [[]],
      faceBlendshapes: [{ categories: [
        { categoryName: "eyeBlinkRight", score: value },
        { categoryName: "other", score: 1 },
        { categoryName: "eyeBlinkLeft", score: value },
      ] }],
    };
    return { ...readEyes(result, 640, 480, tooDark), tooDark };
  };
}

test("replay counts a fast blink on the video clock and isolates clips", () => {
  const session = createSession(0.55);
  session.process(967, infer(0));
  session.process(983, infer(0.9));
  session.process(1000, infer(0));
  session.process(1983, infer(0.9));
  session.process(2000, infer(0));
  const { detectedMs } = session.snapshot();
  assert.deepEqual(detectedMs, [1000]);
  assert.deepEqual(scoreBlink(clip, detectedMs).missedMs, [2000]);
  assert.deepEqual(createSession(0.55).snapshot().detectedMs, []);
});

test("replay ignores a nod, then counts a blink with the head held up", () => {
  const session = createSession(0.55);
  for (let frame = 0; frame < 54; frame++) {
    const tilt = frame >= 12 && frame < 18 ? 0.12 : frame >= 30 ? 0.31 : 0;
    const blink = frame === 44;
    const gap = blink ? 0.065 : tilt ? 0.15 : 0.3;
    const score = blink ? 0.84 : tilt ? 0.59 : 0.06;
    const face = [];
    const shape = [[0,0], [30,0], [70,0], [100,0], [70,100*gap], [30,100*gap]];
    EYE_POINTS.forEach((id,i) => {
      const [x,y] = shape[i % 6];
      face[id] = { x: x / 640, y: y / 480 };
    });
    const matrix = Array(16).fill(0);
    matrix[9] = Math.sin(tilt);
    matrix[10] = Math.cos(tilt);
    session.process(frame * 33, () => ({
      ...readEyes({
        faceLandmarks: [face], facialTransformationMatrixes: [{data: matrix}],
        faceBlendshapes: [{categories: ["eyeBlinkLeft", "eyeBlinkRight"].map(categoryName => ({categoryName, score}))}],
      }, 640, 480, false), tooDark: false,
    }));
  }
  assert.deepEqual(session.snapshot().detectedMs, [45 * 33]);
});

test("replay rejects closures interrupted by darkness, loss of tracking or a missing eye score", () => {
  for (const interrupted of [infer(1, true), infer(null), infer(undefined)]) {
    const session = createSession(0.55);
    session.process(0, infer(0));
    session.process(35, infer(1));
    session.process(70, interrupted);
    session.process(110, infer(0));
    assert.deepEqual(session.snapshot().detectedMs, []);
    assert.equal(session.snapshot().tracked, 3);
  }
});

test("face search skips unnecessary inference then resumes for the next blink", () => {
  const session = createSession(0.55);
  session.process(0, infer(null));
  session.process(1990, infer(null));
  session.process(2000, () => assert.fail("Should skip this frame"));
  session.process(2190, infer(0));
  session.process(2223, infer(0.9));
  session.process(2256, infer(0));
  assert.deepEqual(session.snapshot(), { calls: 5, tracked: 3, dark: 0, detectedMs: [2256] });
});

test("manual labels can be added out of order but cannot overlap", () => {
  const marks = addBlink([clip.blinks[1]], 900, 1000);
  assert.deepEqual(marks, clip.blinks);
  assert.throws(() => addBlink(marks, 800, 901), /overlap/);
  assert.throws(() => addBlink(marks, 800, 800), /forward/);
});

test("manifest selection requires a unique filename, correct duration and a reviewed clip", () => {
  const labels = dataset(clip, calibration);
  assert.equal(findSample(labels, "fixture.mp4", 30000).sample.id, clip.id);
  assert.throws(() => findSample(labels, "cal.mp4", 30000), /reviewed/);
  assert.throws(() => findSample(labels, "missing.mp4", 30000), /matching/);
  assert.throws(() => findSample(labels, "fixture.mp4", 31000), /Duration/);
  const ambiguous = dataset(clip, { ...clip, id: "other", video: "other/fixture.mp4" });
  assert.throws(() => findSample(ambiguous, "fixture.mp4", 30000), /matching/);
  const created = newSample("test.mp4", 1234);
  assert.deepEqual(findSample(dataset(created), "test.mp4", 1234).sample, created);
});

test("replay planning handles fractional frame rates and invalid settings", () => {
  assert.equal(replayPlan(clip, 30000).slots, 899);
  assert.throws(() => replayPlan({ ...clip, fps: 0 }, 30000), /FPS/);
  assert.throws(() => validateSettings({ threshold: 0.15, toleranceMs: 100 }), /Threshold/);
  assert.throws(() => validateSettings({ threshold: 0.55, toleranceMs: NaN }), /tolerance/);
});

// Model a paused video where seeking within a frame returns the same timestamp.
function pausedClip(stamps, durationMs, hint = 0, fps = 30) {
  let positionMs = 0;
  const time = () => stamps.findLast(t => t <= positionMs) ?? stamps[0];
  return async direction => {
    let seeks = 0;
    const moved = await seekAdjacentFrame({ timeMs: time(), positionMs, durationMs: hint },
      durationMs, fps, direction, async target => {
        assert.ok(target >= 0 && target < durationMs);
        assert.ok(++seeks < 40, "frame search must terminate");
        positionMs = target;
        return time();
      });
    return [moved, time()];
  };
}

test("next frame escapes a held first image and finds adjacent frames in both directions", async () => {
  const stamps = [0, 100, 133, 166, 240, 273, 306];
  const step = pausedClip(stamps, 339, 33);
  assert.deepEqual(await step(-1), [false, 0]);
  for (const t of stamps.slice(1)) assert.deepEqual(await step(1), [true, t]);
  assert.deepEqual(await step(1), [false, 306]);
  for (const t of stamps.slice(0, -1).reverse()) assert.deepEqual(await step(-1), [true, t]);
  assert.deepEqual(await step(-1), [false, 0]);
});

test("stepping handles missing durations, short frames and a nonzero first timestamp", async () => {
  const step = pausedClip([70, 85, 100, 135], 170);
  assert.deepEqual(await step(1), [true, 85]);
  assert.deepEqual(await step(1), [true, 100]);
  assert.deepEqual(await step(-1), [true, 85]);
  assert.deepEqual(await step(-1), [true, 70]);
  assert.deepEqual(await step(-1), [false, 70]);
});

test("a rounded duration hint cannot skip frames after a repeated timestamp", async () => {
  const step = pausedClip([0, 33, 67, 100, 133, 167, 200], 233, 31);
  for (const t of [33, 67, 100, 133, 167, 200]) assert.deepEqual(await step(1), [true, t]);
});

test("one-frame clips stop at either end and invalid FPS cannot start a seek", async () => {
  const step = pausedClip([0], 5000);
  assert.deepEqual(await step(1), [false, 0]);
  assert.deepEqual(await step(-1), [false, 0]);
  await assert.rejects(pausedClip([0], 100, 0, 0)(1), /FPS/);
});

test("a stale decoded timestamp uses the displayed frame for stepping and marking", async () => {
  const savedWindow = globalThis.window;
  const savedFrame = globalThis.VideoFrame;
  globalThis.window = globalThis;
  globalThis.VideoFrame = class {
    timestamp = 0;
    duration = 33333;
    close() {}
  };
  class Player extends EventTarget {
    duration = 1;
    position = 0;
    pause() { this.paused = true; }
    get currentTime() { return this.position; }
    set currentTime(time) {
      this.position = time;
      queueMicrotask(() => {
        this.dispatchEvent(new Event("seeked"));
        this.callback?.(0, { mediaTime: Math.floor(time * 30) / 30 });
      });
    }
    requestVideoFrameCallback(callback) { this.callback = callback; return 1; }
    cancelVideoFrameCallback() { this.callback = undefined; }
  }
  try {
    const player = new Player();
    const signal = new AbortController().signal;
    for (const [direction, expected] of [[1, 33], [1, 67], [-1, 33], [-1, 0]]) {
      assert.equal(await stepFrame(player, 30, direction, signal), true);
      assert.equal(Math.round(frameTime(player)), expected);
      assert.equal(player.callback, undefined);
    }
  } finally {
    if (savedWindow === undefined) delete globalThis.window;
    else globalThis.window = savedWindow;
    if (savedFrame === undefined) delete globalThis.VideoFrame;
    else globalThis.VideoFrame = savedFrame;
  }
});

test("cancelled and unlabelled runs never open a recording or load MediaPipe", async () => {
  const controller = new AbortController();
  const settings = { threshold: 0.55, toleranceMs: 150 };
  await assert.rejects(evaluateBlink(null, calibration, settings, controller.signal, () => {}), /labels/);
  controller.abort();
  await assert.rejects(evaluateBlink(null, clip, settings, controller.signal, () => {}), { name: "AbortError" });
});
