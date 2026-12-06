import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";

async function load(name) {
  const source = readFileSync(new URL("../src/lib/" + name + ".ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ES2020 },
  });
  return import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));
}
const { BlinkCalibration } = await load("blinkCalibration");
const { BlinkCounter } = await load("blinkCounter");
const rest = [0.11, 0.04];
const peak = [0.49, 0.26];

function train(profile, sample) {
  profile.start(0);
  for (let t = 0; t <= 12000; t += 40) profile.collect(t, sample(t));
}

test("learns separate eye ranges and detects a weaker blink after setup", () => {
  const p = new BlinkCalibration();
  train(p, t => t % 2400 === 1200 ? peak : rest);
  assert.equal(p.calibrated, true);
  assert.deepEqual(p.adjust(...rest), [0, 0]);
  const c = new BlinkCounter();
  c.update(...p.adjust(...rest), 0);
  c.update(...p.adjust(...peak), 40);
  c.update(...p.adjust(...rest), 80);
  assert.equal(c.total, 1);
  p.reset();
  assert.deepEqual(p.adjust(...peak), peak);
});

test("rejects missing tracking, one spike, a wink and a sustained closure", () => {
  for (const sample of [
    () => null, t => t === 400 ? peak : rest,
    t => t % 2400 === 1200 ? [0.8, 0.04] : rest,
    t => t > 1000 && t < 4000 ? peak : rest,
  ]) {
    const p = new BlinkCalibration();
    train(p, sample);
    assert.equal(p.calibrated, false);
    assert.equal(p.active, false);
  }
});

test("failed and cancelled recalibration preserve the previous profile", () => {
  const p = new BlinkCalibration();
  train(p, t => t % 2400 === 1200 ? peak : rest);
  const before = p.adjust(...peak);
  train(p, () => null);
  p.start(0);
  p.cancel();
  assert.deepEqual(p.adjust(...peak), before);
  assert.equal(p.calibrated, true);
});

test("separated eye peaks cannot establish a calibration profile", () => {
  const p = new BlinkCalibration();
  train(p, t => {
    const phase = t % 2400;
    if (phase >= 1000 && phase < 1120) return [0.8, 0.04];
    if (phase >= 1120 && phase < 1200) return [0.11, 0.8];
    return rest;
  });
  assert.equal(p.calibrated, false);
});
