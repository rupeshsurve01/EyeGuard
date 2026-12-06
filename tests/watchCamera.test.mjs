import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/lib/watchCamera.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ES2020 },
}).outputText;
const { watchCamera } = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));

globalThis.window = globalThis;
globalThis.document = {
  hidden: true,
  createElement: () => ({ getContext: () => ({ drawImage() {} }) }),
};
const tick = () => new Promise(resolve => setImmediate(resolve));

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
  const stop = watchCamera(video, (image, seconds) => samples.push([image.width, image.height, seconds]));
  for (const timestamp of [1000000, 1050000]) {
    feed.enqueue({ timestamp, displayWidth: 640, displayHeight: 480, close() { closed++; } });
  }
  await tick();
  assert.deepEqual(samples, [[640, 480, 1], [640, 480, 1.05]]);
  assert.equal(closed, 2);
  stop();
  await tick();
  assert.equal(cancelled, true);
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
  const stop = watchCamera(video, (_, time) => samples.push(time));
  callback(0, { mediaTime: 1 });
  stop();
  callback(1, { mediaTime: 2 });
  assert.deepEqual(samples, [1]);
  assert.equal(cancelled, 7);
});
