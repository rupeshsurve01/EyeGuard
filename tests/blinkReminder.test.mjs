import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/lib/blinkReminder.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ES2020 },
}).outputText;
const { BlinkWindow, reminderPlan } = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));

test("35 blinks in five minutes gives 7, then old blinks expire", () => {
  const w = new BlinkWindow();
  for (let t = 0; t < 300000; t += 100) w.update(t, true, t > 0 && t <= 35000 && t % 1000 === 0);
  assert.equal(w.snapshot().average, null);
  w.update(300000, true, false);
  assert.equal(w.snapshot().average, 7);
  for (let t = 300100; t <= 301000; t += 100) w.update(t, true, false);
  assert.equal(w.snapshot().average, 6.8);
});

test("brief loss pauses tracking and long loss resets it", () => {
  const w = new BlinkWindow();
  for (let t = 0; t <= 10000; t += 100) w.update(t, true, false);
  w.update(10100, false, false);
  assert.equal(w.snapshot().reliable, false);
  w.update(12000, true, false);
  assert.equal(w.snapshot().seconds, 10);
  w.update(18000, true, false);
  assert.equal(w.snapshot().seconds, 0);
});

test("verified zero is distinct from missing data", () => {
  const w = new BlinkWindow();
  for (let t = 0; t <= 300000; t += 100) w.update(t, true, false);
  assert.equal(w.snapshot().average, 0);
  assert.equal(reminderPlan(0, 0, 300000).remaining, 0);
  w.update(300100, false, false);
  assert.equal(reminderPlan(w.snapshot().average, 0, 300100), null);
});

test("exact boundaries use the unrounded average", () => {
  for (const rate of [0, 4.8]) assert.equal(reminderPlan(rate, 0, 1).minutes, 15);
  for (const rate of [5, 7, 9.8]) assert.equal(reminderPlan(rate, 0, 1).minutes, 30);
  for (const rate of [10, 15, null, NaN]) assert.equal(reminderPlan(rate, 0, 1), null);
});

test("current rate selects the interval from the last alert even after recovery", () => {
  const last = 1000000;
  assert.equal(reminderPlan(3, last, last + 899999).remaining, 1);
  assert.equal(reminderPlan(3, last, last + 900000).remaining, 0);
  assert.equal(reminderPlan(7, last, last + 900000).remaining, 900000);
  assert.equal(reminderPlan(12, last, last + 1000000), null);
  assert.equal(reminderPlan(7, last, last + 1799999).remaining, 1);
  assert.equal(reminderPlan(7, last, last + 1800000).remaining, 0);
});

test("one hour of steady tracking produces only the intended reminders", () => {
  for (const [interval, expected] of [[20000, [5,20,35,50]], [10000,[5,35]], [5000,[]]]) {
    const w = new BlinkWindow();
    let last = 0;
    const alerts = [];
    for (let t = 0; t <= 3600000; t += 100) {
      w.update(t, true, t % interval === 0);
      if (reminderPlan(w.snapshot().average, last, t)?.remaining === 0) {
        last = t;
        alerts.push(t / 60000);
      }
    }
    assert.deepEqual(alerts, expected);
  }
});
