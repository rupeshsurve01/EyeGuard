import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";

// Compile the pure counter in memory, without requiring a browser or webcam.
const source = readFileSync(new URL("../src/lib/blinkCounter.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ES2020 } });
const { BlinkCounter, eyeGaps, EYE_POINTS } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

function calibrated() {
  const c = new BlinkCounter();
  c.setThreshold(0.25);
  for (let t = 0; t < 400; t += 33) c.update(0.05, 0.06, t, [0.30, 0.28]);
  return c;
}

test("weak single-frame blink counts when both eyelids narrow and reopen", () => {
  const c = calibrated();
  c.update(0.19, 0.18, 430, [0.15, 0.14]);
  assert.equal(c.total, 0);
  c.update(0.06, 0.05, 447, [0.3, 0.28]);
  assert.equal(c.total, 1);
});

test("adjacent eye score peaks count once", () => {
  const c = calibrated();
  c.update(0.45, 0.12, 430);
  c.update(0.13, 0.44, 463);
  c.update(0.05, 0.05, 496);
  assert.equal(c.total, 1);
});

test("rejects a one-sided narrowing, weak noise and separated peaks", () => {
  const c = calibrated();
  c.update(0.20, 0.19, 430, [0.12, 0.28]);
  c.update(0.05, 0.05, 465, [0.30, 0.28]);
  c.update(0.05, 0.05, 500, [0.12, 0.12]);
  c.update(0.05, 0.05, 535, [0.30, 0.28]);
  c.update(0.4, 0.05, 570);
  c.update(0.05, 0.4, 670);
  c.update(0.05, 0.05, 710);
  assert.equal(c.total, 0);
});

test("tracking loss cancels a geometry-assisted blink", () => {
  const c = calibrated();
  c.update(0.2, 0.2, 430, [0.12, 0.12]);
  c.update(null, null, 463);
  c.update(0.05, 0.05, 496, [0.3, 0.28]);
  assert.equal(c.total, 0);
});

test("eye ratio accounts for rectangular frames and ignores unusable points", () => {
  const face = [];
  const shape = [[0,0],[0.03,0],[0.07,0],[0.1,0],[0.07,0.05],[0.03,0.05]];
  EYE_POINTS.forEach((id,i) => {
    const [x,y] = shape[i%6];
    face[id] = {x,y};
  });
  assert.deepEqual(eyeGaps(face, 1000, 500), [0.25,0.25]);
  assert.equal(eyeGaps(face, 50, 25), undefined);
  assert.equal(eyeGaps([], 1000, 500), undefined);
});

function blink(counter, start) {
  counter.update(0.1, 0.1, start);
  counter.update(0.9, 0.9, start + 50);
  counter.update(0.9, 0.9, start + 100);
  counter.update(0.1, 0.1, start + 150);
}

test("strong bilateral closure lasting one 60 fps frame counts once", () => {
  const c = new BlinkCounter();
  c.update(0.05, 0.05, 0);
  c.update(0.8, 0.9, 17);
  c.update(0.05, 0.05, 34);
  assert.equal(c.total, 1);
});

test("partial narrowing plus a rise in both scores catches a weak fast blink", () => {
  const c = calibrated();
  c.update(0.17, 0.16, 430, [0.22, 0.20], 9010);
  c.update(0.05, 0.05, 447, [0.30, 0.28], 9090);
  assert.equal(c.total, 1);
  assert.match(c.lastDecision, /17 ms/);
  assert.equal(c.lastMinute(69089), 1);
  assert.equal(c.lastMinute(69090), 0);
});

test("partial narrowing without a rise in both scores is ignored", () => {
  const c = calibrated();
  c.update(0.18, 0.07, 430, [0.22, 0.20]);
  c.update(0.05, 0.05, 463, [0.30, 0.28]);
  assert.equal(c.total, 0);
});

test("steady elevated resting scores do not validate a partial dip", () => {
  const c = new BlinkCounter();
  c.setThreshold(0.25);
  for (let t = 0; t < 400; t += 33) c.update(0.14, 0.14, t, [0.3, 0.28]);
  c.update(0.17, 0.16, 430, [0.22, 0.20]);
  c.update(0.14, 0.14, 463, [0.3, 0.28]);
  assert.equal(c.total, 0);
});

test("counts a brief closure sampled at 30 fps", () => {
  const c = new BlinkCounter();
  c.update(0.1, 0.1, 0);
  c.update(0.8, 0.8, 33);
  c.update(0.1, 0.1, 66);
  assert.equal(c.total, 1);
});

test("higher sensitivity catches weaker bilateral closures but ignores winks", () => {
  const c = new BlinkCounter();
  const weak = t => {
    c.update(0.08, 0.09, t);
    c.update(0.42, 0.46, t + 50);
    c.update(0.08, 0.09, t + 100);
  };
  weak(0);
  assert.equal(c.total, 0);
  c.setThreshold(0.4);
  weak(400);
  assert.equal(c.total, 1);
  c.update(0.75, 0.12, 650);
  c.update(0.08, 0.09, 720);
  assert.equal(c.total, 1);
});

test("changing sensitivity clears a pending closure and preserves totals", () => {
  const c = new BlinkCounter();
  blink(c, 0);
  c.update(0.8, 0.8, 350);
  c.setThreshold(0.4);
  c.update(0.1, 0.1, 430);
  assert.equal(c.total, 1);
  assert.equal(c.lastMinute(430), 1);
});

test("counts a complete blink once and supports repeated blinks", () => {
  const c = new BlinkCounter();
  blink(c, 0);
  c.update(0.1, 0.1, 200);
  assert.equal(c.total, 1);
  blink(c, 400);
  assert.equal(c.total, 2);
});
test("requires an open baseline and ignores winks", () => {
  const c = new BlinkCounter();
  c.update(0.9, 0.9, 0);
  c.update(0.1, 0.1, 100);
  c.update(0.9, 0.1, 150);
  c.update(0.1, 0.1, 250);
  assert.equal(c.total, 0);
});
test("discards interrupted sequences and stale frames", () => {
  for (const loss of [null, NaN]) {
    const c = new BlinkCounter();
    c.update(0.1, 0.1, 0);
    c.update(0.9, 0.9, 50);
    c.update(loss, loss, 100);
    c.update(0.1, 0.1, 150);
    assert.equal(c.total, 0);
  }
  const c = new BlinkCounter();
  c.update(0.1, 0.1, 0);
  c.update(0.9, 0.9, 50);
  c.update(0.1, 0.1, 400);
  assert.equal(c.total, 0);
});
test("rejects short noise and prolonged eye closure", () => {
  const c = new BlinkCounter();
  c.update(0.1, 0.1, 0);
  c.update(0.9, 0.9, 50);
  c.update(0.1, 0.1, 60);
  assert.equal(c.total, 0);
  c.update(0.9, 0.9, 100);
  for (let t = 200; t < 900; t += 100) c.update(0.9, 0.9, t);
  c.update(0.1, 0.1, 900);
  assert.equal(c.total, 0);
});
test("hysteresis and cooldown suppress duplicate counts", () => {
  const c = new BlinkCounter();
  blink(c, 0);
  c.update(0.9, 0.9, 170);
  c.update(0.4, 0.4, 200);
  c.update(0.1, 0.1, 220);
  assert.equal(c.total, 1);
});
test("rolling minute expires old blinks without losing the session total", () => {
  const c = new BlinkCounter();
  blink(c, 0);
  blink(c, 1000);
  assert.equal(c.lastMinute(60_150), 1);
  assert.equal(c.lastMinute(61_150), 0);
  assert.equal(c.total, 2);
});
