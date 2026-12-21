import test from "node:test";
import assert from "node:assert/strict";
import { initialActivity, updateActivity } from "../src/lib/activity.ts";
import { elapsed, INITIAL_REMINDERS } from "../src/config/reminders.ts";
import { BlinkWindow, reminderPlan } from "../src/lib/blinkReminder.ts";
import { FaceSearch } from "../src/lib/watchCamera.ts";

test("without a camera Windows input keeps the session active until 60 seconds idle", () => {
  const typing = updateActivity(initialActivity, 0, 0, null);
  const reading = updateActivity(typing, 1000, 59, null);
  assert.equal(reading.mode, "active");
  assert.equal(reading.sessionSeconds, 1);
  const away = updateActivity(reading, 2000, 60, null);
  assert.equal(away.mode, "idle");
  assert.equal(away.sessionSeconds, 0);
  assert.equal(away.activeSeconds, 1);
});

test("a lecture keeps both reminder clocks running across the Windows idle boundary", () => {
  let activity = initialActivity;
  for (let seconds = 0; seconds <= 7200; seconds++) {
    const now = seconds * 1000;
    activity = updateActivity(activity, now, seconds, now);
    assert.equal(activity.mode, seconds < 60 ? "active" : "viewing");
    assert.equal(activity.sessionSeconds, seconds);
  }
  const typing = updateActivity(activity, 7201000, 0, null);
  assert.equal(typing.mode, "active");
  assert.equal(elapsed(INITIAL_REMINDERS[0], typing), 7201);
  assert.equal(elapsed(INITIAL_REMINDERS[1], typing), 7201);
});

test("brief face loss is tolerated but stale frames cannot keep a session alive", () => {
  const viewing = updateActivity(initialActivity, 1000, 90, 1000);
  const brief = updateActivity(viewing, 2999, 91, 1000);
  assert.equal(brief.mode, "viewing");
  const away = updateActivity(brief, 3000, 92, 1000);
  assert.equal(away.mode, "idle");
  assert.equal(away.activeSeconds, brief.activeSeconds);
  assert.equal(away.sessionSeconds, 0);
  const returned = updateActivity(away, 4000, 93, 3990);
  assert.equal(returned.mode, "viewing");
  assert.equal(returned.sessionSeconds, 0);
  assert.equal(returned.activeSeconds, away.activeSeconds);
});

test("clearing the camera signal on stop or disconnect drops passive viewing", () => {
  const viewing = updateActivity(initialActivity, 1000, 100, 1000);
  assert.equal(updateActivity(viewing, 1100, 100, null).mode, "idle");
  assert.equal(updateActivity(viewing, 1100, 0, null).mode, "active");
});

test("sleep and backward clock changes cannot add time or reuse future frames", () => {
  const start = updateActivity(initialActivity, 1000, 60, 1000);
  const reading = updateActivity(start, 2000, 61, 2000);
  const wake = updateActivity(reading, 90000, 149, 90000);
  assert.equal(wake.activeSeconds, 1);
  assert.equal(wake.sessionSeconds, 0);
  const earlier = updateActivity(wake, 89000, 150, 90000);
  assert.equal(earlier.mode, "idle");
  assert.equal(earlier.activeSeconds, 1);
});

test("passive viewing supports the five-minute blink window without counting missing samples", () => {
  let activity = initialActivity;
  const window = new BlinkWindow();
  for (let ms = 0; ms <= 300000; ms += 100) {
    if (ms % 1000 === 0) activity = updateActivity(activity, ms, 60 + ms / 1000, ms);
    window.update(ms, activity.mode !== "idle", ms > 0 && ms % 10000 === 0);
  }
  assert.equal(window.snapshot().average, 6);
  assert.equal(reminderPlan(window.snapshot(), null, [], 300000, false).message.blink.kind, "first");
  assert.equal(window.update(300100, false, false), 0);
  assert.equal(window.snapshot().average, null);
});

test("reduced face checks can wake passive viewing without keyboard input", () => {
  const search = new FaceSearch();
  search.observe(0, false);
  search.observe(2000, false);
  const idle = updateActivity(initialActivity, 2000, 90, null);
  assert.equal(search.shouldProcess(2100, false), false);
  assert.equal(search.shouldProcess(2200, false), true);
  search.observe(2200, true);
  assert.equal(search.shouldProcess(2233, false), true);
  assert.equal(updateActivity(idle, 3000, 91, 2200).mode, "viewing");
});
