import assert from "node:assert/strict";
import test from "node:test";
import { createLightAdjuster, eyeRegion, medianBrightness, lightSettings } from "../src/lib/lowLight.ts";

test("normal light passes through, dim light gets bounded correction", () => {
  assert.equal(lightSettings(150).gain, 1);
  assert.equal(lightSettings(50).gain, 1.7);
  assert.equal(lightSettings(20).gain, 2.4);
  assert.equal(lightSettings(20).tooDark, false);
});
test("near-black frames flag unreliable tracking", () => {
  assert.equal(lightSettings(0).tooDark, true);
  assert.equal(lightSettings(12).tooDark, true);
  assert.equal(lightSettings(12).gamma, 1);
  assert.equal(lightSettings(13).tooDark, false);
});
test("gamma lifts dim midtones while retaining highlight detail", () => {
  const { gamma } = lightSettings(50);
  const adjusted = value => 255 * (value / 255) ** gamma;
  assert.equal(Math.round(adjusted(50)), 85);
  assert.ok(adjusted(200) > 200 && adjusted(200) < adjusted(240));
  assert.equal(adjusted(255), 255);
  assert.equal(lightSettings(85).gamma, 1);
  assert.equal(lightSettings(255).gamma, 1);
  for (let level = 13; level < 81; level++) {
    const { gamma } = lightSettings(level);
    assert.ok(gamma > 0 && gamma < 1);
    assert.ok(255 * (level / 255) ** gamma <= level * 2.4 + 1e-6);
  }
});

test("meter pauses on sudden darkness, recovers, and reuses the fallback without WebGL", t => {
  let level = 150, reads = 0, attempts = 0;
  const video = { videoWidth: 640, videoHeight: 480 };
  const ctx = { drawImage() {}, getImageData() {
    reads++;
    return { data: Uint8ClampedArray.of(level, level, level, 255) };
  } };
  const fallback = { filter: "", canvas: {}, drawImage() {} };
  globalThis.document = { createElement: () => ({
    getContext(type, options) {
      if (type === "webgl2") { attempts++; return null; }
      return options?.willReadFrequently ? ctx : fallback;
    },
  }) };
  t.after(() => { delete globalThis.document; });
  const lighting = createLightAdjuster();
  assert.equal(lighting.prepare(video, 0).input, video);
  level = 0;
  lighting.prepare(video, 349);
  assert.equal(reads, 1);
  assert.equal(lighting.prepare(video, 350).tooDark, true);
  assert.equal(attempts, 0);
  level = 50;
  const dim = lighting.prepare(video, 700);
  assert.equal(dim.tooDark, false);
  assert.equal(dim.correction, "brightness");
  assert.equal(dim.input, fallback.canvas);
  assert.equal(fallback.filter, "brightness(1.7)");
  video.videoWidth = 1280;
  const requested = lighting.prepare(video, 750, true);
  assert.equal(requested.input.width, 1280);
  assert.equal(requested.correction, "brightness");
  assert.equal(attempts, 1);
  level = 200;
  assert.equal(lighting.prepare(video, 1050, true).input, video);
  assert.equal(fallback.canvas.width, 1280, "short changes should reuse the buffer");
  lighting.prepare(video, 11_000);
  assert.deepEqual([fallback.canvas.width, fallback.canvas.height], [0, 0]);
  level = 20;
  lighting.prepare(video, 11_400);
  assert.equal(lighting.prepare(video, 11_800).correction, "brightness");
  assert.equal(fallback.canvas.width, 1280);
  assert.equal(attempts, 1, "an unsupported GPU should not be retried");
  lighting.dispose();
  assert.deepEqual([fallback.canvas.width, fallback.canvas.height], [0, 0]);
});
test("a bright outlier does not hide a dim region", () => {
  const pixels = Uint8ClampedArray.from([32,32,32,255,32,32,32,255,255,255,255,255]);
  assert.equal(Math.round(medianBrightness(pixels)), 32);
});
test("meter stays in frame near an edge and follows eye position", () => {
  const face = [];
  face[33] = {x:0.8,y:0.02};
  face[263] = {x:0.99,y:0.02};
  const r = eyeRegion(face);
  assert.ok(r.x > 0.6 && r.x + r.w <= 1 && r.y === 0);
});
