import test from "node:test";
import assert from "node:assert/strict";
import { BlinkWindow, reminderPlan, sentTimes } from "../src/lib/blinkReminder.ts";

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
  assert.equal(reminderPlan(w.snapshot(), null, [], 300000, false).message.blink.label, "0 blinks/min");
  w.update(300100, false, false);
  assert.equal(reminderPlan(w.snapshot(), null, [], 300100, false).message, undefined);
});

const minute = 60_000;
const now = 60 * minute;
const sample = (average, recent = average, after = 0) => ({
  reliable: true, average, recent, trackedMs: (5 + after) * minute,
});
const last = { trackedMs: 5 * minute, rate: 8 };
function response(rate, minutes, start = last, celebrate = false) {
  return reminderPlan(sample(8, rate, minutes), start, [now], now + minutes * minute, celebrate);
}

test("only a reliable five-minute rate below 10 starts a sequence", () => {
  for (const rate of [0, 4.8, 5, 7, 9.8]) {
    const plan = reminderPlan(sample(rate), null, [], now, false);
    assert.equal(plan.message.blink.kind, "first");
    assert.equal(plan.next.rate, rate);
  }
  for (const rate of [10, 15, null, NaN, -1]) {
    assert.equal(reminderPlan(sample(rate), null, [], now, false).message, undefined);
  }
});

test("the response uses two fresh tracked minutes, excluding the blink at the alert", () => {
  const w = new BlinkWindow();
  for (let t = 0; t <= 300000; t += 100) w.update(t, true, t > 0 && t % 10000 === 0);
  const first = reminderPlan(w.snapshot(), null, [], 300000, true);
  assert.equal(first.next.rate, 6);
  // Short pause, then 24 blinks in exactly 120 seconds of usable measurements.
  w.update(300100, false, false);
  for (let t = 302000; t < 422000; t += 100) w.update(t, true, t > 302000 && (t-302000) % 5000 === 0);
  assert.equal(reminderPlan(w.snapshot(), first.next, [300000], 421900, true).message, undefined);
  w.update(422000, true, true);
  assert.equal(w.snapshot().recent, 12);
  assert.equal(w.snapshot().average, 8.4);
  const recovery = reminderPlan(w.snapshot(), first.next, [300000], 422000, true);
  assert.equal(recovery.message.blink.kind, "recovered");
  assert.equal(recovery.message.blink.label, "6 \u2192 12 blinks/min");
  assert.equal(reminderPlan(w.snapshot(), recovery.next, [300000,422000], 422001, true).message, undefined);
});

test("a fall of two or more compares rates, with a faster follow-up strictly below five", () => {
  assert.equal(response(4.5, 2.99).message, undefined);
  assert.equal(response(4.5, 3).message.blink.label, "8 \u2192 4.5 blinks/min");
  assert.equal(response(5, 3).message, undefined);
  assert.equal(response(6, 5).message.blink.kind, "lower");
  assert.equal(response(6.5, 5).message.blink.kind, "steady");
  assert.equal(response(8, 4.99).message, undefined);
  assert.equal(response(8, 5).message.blink.label, "8 blinks/min");
});

test("partial improvement stays on the dashboard and gets extra time", () => {
  const start = { ...last, rate: 5 };
  assert.match(response(7, 2, start).trend, /more often/);
  assert.equal(response(9, 5, start, true).message, undefined);
  assert.equal(response(9, 7, start, true).message.blink.kind, "steady");
  assert.doesNotMatch(response(6.5, 2, start).trend, /more often/);
});

test("recovery cancels follow-ups, ignores tiny gains, and only celebrates once with opt-in", () => {
  assert.equal(response(12, 1.99, last, true).message, undefined);
  assert.equal(response(10, 2).message, undefined);
  assert.equal(response(10, 2).next.recoveredFrom, 8);
  assert.equal(response(10, 2, { ...last, rate: 9 }, true).message, undefined);
  const recovered = response(10, 2, last, true);
  assert.equal(recovered.message.blink.kind, "recovered");
  assert.equal(response(11, 4, recovered.next, true).message, undefined);
  assert.equal(response(4, 6.99, recovered.next, true).message, undefined);
  assert.equal(response(4, 7, recovered.next, true).message.blink.kind, "first");
});

test("preserve the full 15-minute quiet period across camera or app restarts", () => {
  const history = sentTimes([0, -1, null, "time", now+10, now-20*minute, now-6*minute, now-3*minute, now], now);
  assert.deepEqual(history, [now-6*minute, now-3*minute, now]);
  for (const checkpoint of [null, last]) {
    const plan = reminderPlan(sample(4, 4, 14), checkpoint, history, now+15*minute-1, true);
    assert.equal(plan.message, undefined);
    assert.match(plan.status, /quiet/);
    assert.equal(reminderPlan(sample(4, 4, 15), checkpoint, history, now+15*minute, true).message.blink.kind, "first");
  }
  const quiet = reminderPlan(sample(4, 14, 2), last, history, now+2*minute, true);
  assert.equal(quiet.message, undefined);
  assert.match(quiet.trend, /more often/);
  assert.equal(reminderPlan(sample(4), null, [now], now+minute, false).message, undefined);
  assert.deepEqual(sentTimes({}, now), []);
});

test("one hour of steady tracking respects repeated three-alert limits", () => {
  for (const [interval, expected] of [
    [20000, [5,8,11,26,29,32,47,50,53]],
    [10000, [5,10,15,30,35,40,55,60]],
    [5000, []],
  ]) {
    const w = new BlinkWindow();
    let checkpoint = null;
    const alerts = [];
    for (let t = 0; t <= 3600000; t += 100) {
      w.update(t, true, t % interval === 0);
      if (t % 1000 !== 0) continue;
      const plan = reminderPlan(w.snapshot(), checkpoint, alerts, t, true);
      if (plan.message) alerts.push(t);
      if (plan.next) checkpoint = plan.next;
    }
    assert.deepEqual(alerts.map(time => time / minute), expected);
  }
});
