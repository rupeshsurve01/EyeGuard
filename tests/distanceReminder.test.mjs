import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("../src/lib/distanceReminder.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ES2020 },
});
const { DistanceTimer, defaults } = await import(
  "data:text/javascript;base64," + Buffer.from(outputText).toString("base64")
);
const enabled = { ...defaults, enabled: true };

function session() {
  const timer = new DistanceTimer();
  let time = -100;
  return (cm, frames, options = enabled, last = 0, step = 100) => {
    let due = false;
    while (frames--) {
      time += step;
      due = timer.update(cm, options, time, 1000 + time, last);
    }
    return due;
  };
}

test("off by default, strict limits and independent durations", () => {
  const run = session();
  assert.equal(run(20, 400, defaults), false);
  assert.equal(run(40, 400), false);
  assert.equal(run(25, 300), false);
  assert.equal(run(25, 1), true);
  assert.equal(run(50, 1), false);
  assert.equal(run(24, 150), false);
  assert.equal(run(24, 1), true);
});

test("a brief blink pauses timing without sending or erasing progress", () => {
  const run = session();
  run(20, 150);
  assert.equal(run(undefined, 2), false);
  assert.equal(run(20, 1), false);
  assert.equal(run(20, 1), true);
});

test("repeated short tracking losses pause progress and never trigger on missing frames", () => {
  const run = session();
  for (let i = 0; i < 5; i++) {
    assert.equal(run(18, 30), false);
    assert.equal(run(undefined, 8), false);
  }
  assert.equal(run(18, 5), false);
  assert.equal(run(18, 1), true);
});

test("status explains the countdown, tracking loss and cooldown", () => {
  const timer = new DistanceTimer();
  timer.update(20, enabled, 100, 1000, 0);
  assert.match(timer.status(1000, 0), /15 tracked seconds/);
  timer.update(undefined, enabled, 200, 1100, 0);
  assert.match(timer.status(1100, 0), /Paused/);
  assert.match(timer.status(11000, 1000), /14:50/);
});

test("prolonged tracking loss and stalled frames reset timing", () => {
  for (const interrupt of [
    run => run(undefined, 21),
    run => run(20, 1, enabled, 0, 900),
  ]) {
    const run = session();
    run(20, 150);
    assert.equal(interrupt(run), false);
    assert.equal(run(20, 2), false);
  }
});

test("changing limits starts fresh and respects the selected distance", () => {
  const run = session();
  const custom = { ...enabled, close: 35 };
  run(32, 300);
  assert.equal(run(32, 150, custom), false);
  assert.equal(run(32, 1, custom), true);
});

test("both limits share a full 15 minute cooldown across sessions", () => {
  for (const cm of [20, 35]) {
    const run = session();
    assert.equal(run(cm, 9000, enabled, 1000), false);
    assert.equal(run(cm, 1, enabled, 1000), true);
  }
});
