import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/lib/watchCamera.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ES2020 },
}).outputText;
const { watchCamera, FaceSearch, previewContext, releaseCanvas, VideoStall } = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));

test("stalls require sustained frame loss and ignore suspended hidden previews", () => {
  const stall = new VideoStall();
  assert.equal(stall.check(0, false), false);
  assert.equal(stall.check(9_999, false), false);
  stall.reset();
  assert.equal(stall.check(10_000, false), false);
  assert.equal(stall.check(20_000, false), true);
  assert.equal(stall.check(30_000, true), false);
  assert.equal(stall.check(60_000, true), false);
  assert.equal(stall.check(61_000, true, { muted: true }), false);
  assert.equal(stall.check(71_000, true, { muted: true }), true);
});

globalThis.window = globalThis;
globalThis.document = {
  hidden: true,
  createElement: () => ({ getContext: () => ({ drawImage() {} }) }),
};
const tick = () => new Promise(resolve => setImmediate(resolve));

test("eye overlay releases its buffer in the tray, on other pages and at stop", t => {
  const ctx = { clearRect() {} };
  let visible = true;
  const canvas = { width: 0, height: 0, getClientRects: () => visible ? [{}] : [], getContext: () => ctx };
  t.after(() => { document.hidden = true; });
  document.hidden = false;
  assert.equal(previewContext(canvas, 1280, 720), ctx);
  assert.deepEqual([canvas.width, canvas.height], [1280, 720]);
  document.hidden = true;
  assert.equal(previewContext(canvas, 1280, 720), null);
  assert.deepEqual([canvas.width, canvas.height], [0, 0]);
  document.hidden = false;
  assert.equal(previewContext(canvas, 640, 480), ctx);
  assert.deepEqual([canvas.width, canvas.height], [640, 480]);
  visible = false;
  assert.equal(previewContext(canvas, 640, 480), null);
  assert.equal(canvas.width, 0);
  visible = true;
  assert.equal(previewContext(canvas, 640, 480), ctx);
  releaseCanvas(canvas);
  assert.deepEqual([canvas.width, canvas.height], [0, 0]);
});

test("only sustained face absence reduces processing and returning resumes the full stream", () => {
  const search = new FaceSearch();
  for (let t = 0; t < 2000; t += 20) {
    assert.equal(search.shouldProcess(t, false), true);
    search.observe(t, false);
  }
  assert.equal(search.shouldProcess(2000, false), false);
  assert.equal(search.shouldProcess(2000, true), true);
  assert.equal(search.shouldProcess(2180, false), true);
  search.observe(2180, true);
  assert.equal(search.shouldProcess(2196, false), true);
  search.observe(2196, false);
  assert.equal(search.shouldProcess(2212, false), true);
  search.reset();
  assert.equal(search.searching(5000), false);
});

test("a one-frame fast blink stays observable at 30 and 60 FPS", async () => {
  const counterSource = readFileSync(new URL("../src/lib/blinkCounter.ts", import.meta.url), "utf8");
  const code = ts.transpileModule(counterSource, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ES2020 },
  }).outputText;
  const { BlinkCounter } = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
  for (const fps of [30, 60]) {
    const counter = new BlinkCounter();
    const search = new FaceSearch();
    for (let frame = 0; frame < fps * 20; frame++) {
      const now = frame * 1000 / fps;
      assert.equal(search.shouldProcess(now, false), true);
      search.observe(now, true);
      const closed = frame % fps === 15;
      const score = closed ? 0.9 : 0.05;
      counter.update(score, score, now, closed ? [0.05, 0.04] : [0.3, 0.3]);
    }
    assert.equal(counter.total, 20);
  }
});

test("hidden camera receives frames without repaint, releases each frame and cancels on stop", async () => {
  const track = {};
  let feed, cancelled = false, closed = 0;
  globalThis.MediaStreamTrackProcessor = class {
    constructor(options) {
      assert.equal(options.track, track);
      assert.equal(options.maxBufferSize, 1);
      this.readable = new ReadableStream({
        start(controller) { feed = controller; },
        cancel() { cancelled = true; },
      });
    }
  };
  const video = { srcObject: { getVideoTracks: () => [track] } };
  const samples = [];
  let checks = 0;
  let buffer;
  const stop = watchCamera(video, (image, seconds) => {
    buffer ??= image;
    assert.equal(image, buffer);
    samples.push([image.width, image.height, seconds]);
  },
    () => ++checks !== 2);
  for (const timestamp of [1000000, 1025000, 1050000]) {
    feed.enqueue({ timestamp, displayWidth: 640, displayHeight: 480, close() { closed++; } });
  }
  await tick();
  assert.deepEqual(samples, [[640, 480, 1], [640, 480, 1.05]]);
  assert.equal(closed, 3);
  stop();
  await tick();
  assert.equal(cancelled, true);
  assert.deepEqual([buffer.width, buffer.height], [0, 0]);
});

test("older runtimes use preview callbacks and ignore late callbacks after stop", () => {
  delete globalThis.MediaStreamTrackProcessor;
  let callback, cancelled;
  const video = {
    readyState: 4, paused: false,
    requestVideoFrameCallback(fn) { callback = fn; return 7; },
    cancelVideoFrameCallback(id) { cancelled = id; },
  };
  const samples = [];
  let allow = false;
  const stop = watchCamera(video, (_, time) => samples.push(time), () => allow);
  callback(0, { mediaTime: 0.5 });
  allow = true;
  callback(0, { mediaTime: 1 });
  stop();
  callback(1, { mediaTime: 2 });
  assert.deepEqual(samples, [1]);
  assert.equal(cancelled, 7);
});
