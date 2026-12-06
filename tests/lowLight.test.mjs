import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("../src/lib/lowLight.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ES2020 },
});
const { eyeRegion, medianBrightness, lightSettings } =
  await import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));

test("normal light passes through, dim light gets bounded correction", () => {
  assert.equal(lightSettings(150).gain, 1);
  assert.equal(lightSettings(50).gain, 1.7);
  assert.equal(lightSettings(20).gain, 2.4);
  assert.equal(lightSettings(20).tooDark, false);
});
test("near-black frames flag unreliable tracking", () => {
  assert.equal(lightSettings(0).tooDark, true);
  assert.equal(lightSettings(12).tooDark, true);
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
