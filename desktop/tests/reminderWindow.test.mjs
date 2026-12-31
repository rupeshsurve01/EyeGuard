import test from "node:test";
import assert from "node:assert/strict";
import { createReminderGate } from "../src/lib/reminderWindow.ts";

test("simultaneous reminders wait for the first listener and reuse the window", async () => {
  let ready, starts = 0, cleanups = 0, delivered = 0;
  const prepare = createReminderGate(async listener => {
    ready = listener;
    return () => { cleanups++; };
  }, async () => {
    assert.ok(ready);
    return ++starts === 1;
  });
  assert.equal(starts, 0);
  const first = prepare().then(() => delivered++);
  const second = prepare().then(() => delivered++);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(starts, 1);
  assert.equal(delivered, 0);
  ready();
  await Promise.all([first, second]);
  assert.equal(delivered, 2);
  assert.equal(cleanups, 1);
  await prepare();
  assert.equal(cleanups, 2);
});

test("a fast overlay can signal before native creation returns", async () => {
  let ready;
  const prepare = createReminderGate(async fn => {
    ready = fn;
    return () => {};
  }, async () => {
    ready();
    return true;
  });
  await prepare();
});

test("failed startup and timeout release the listener and allow a retry", async () => {
  let attempts = 0, cleanups = 0;
  const prepare = createReminderGate(async () => () => { cleanups++; }, async () => {
    if (++attempts === 1) throw new Error("creation failed");
    return attempts === 2;
  }, 20);
  await assert.rejects(prepare(), /creation failed/);
  await assert.rejects(prepare(), /timed out/);
  await prepare();
  assert.equal(cleanups, 3);
});
