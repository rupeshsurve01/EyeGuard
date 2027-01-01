import test from "node:test";
import assert from "node:assert/strict";
import { finishSetup, initialSetup, launchesAtSignIn } from "../src/lib/onboarding.ts";
import { loadChoices, saveChoices } from "../src/lib/privacy.ts";

const draft = { camera: true, history: true, launch: true, notifications: false };
const doNotChangeStartup = () => assert.fail("Unexpected Windows startup change");

test("setup preselects camera features and history without saving or enabling automatic monitoring", async t => {
  useTestStorage(t);
  for (const notifications of [true, false]) {
    const defaults = initialSetup(notifications);
    assert.deepEqual(defaults, { camera: true, history: true, notifications, launch: false });
    assert.equal(loadChoices(), null);
    assert.deepEqual(await finishSetup(defaults, "off", doNotChangeStartup), {
      choices: { camera: true, retention: -1 }, notifications,
    });
  }
});

test("skipping discards setup choices and preserves notification and startup preferences", async () => {
  for (const mode of [null, "off", "window", "tray"]) {
    assert.deepEqual(await finishSetup(null, mode, doNotChangeStartup), {
      choices: { camera: false, retention: 0 },
    });
  }
});

test("camera and history can be turned off independently without Windows startup support", async () => {
  for (const camera of [true, false]) {
    for (const history of [true, false]) {
      const result = await finishSetup({ ...initialSetup(false), camera, history }, null, doNotChangeStartup);
      assert.deepEqual(result, { choices: { camera, retention: history ? -1 : 0 }, notifications: false });
    }
  }
});

test("unchanged and legacy sign-in registrations are left intact", async () => {
  for (const mode of ["off", "window", "tray"]) {
    assert.equal(launchesAtSignIn(mode), mode !== "off");
    await finishSetup({ ...draft, launch: mode !== "off" }, mode, doNotChangeStartup);
  }
});

function useTestStorage(t) {
  const saved = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  });
}

test("skipping persists a valid camera-off choice for the next launch", async t => {
  useTestStorage(t);
  assert.equal(loadChoices(), null);
  const skipped = await finishSetup(null, "off", doNotChangeStartup);
  assert.equal(saveChoices(skipped.choices), true);
  assert.deepEqual(loadChoices(), { camera: false, retention: 0 });
});

test("finishing with startup enabled never grants automatic access to a camera", async t => {
  useTestStorage(t);
  const calls = [];
  assert.equal(loadChoices(), null);
  const result = await finishSetup(draft, "off", async enabled => {
    calls.push(enabled);
    return "tray";
  });
  assert.deepEqual(calls, [true]);
  assert.equal(saveChoices(result.choices), true);
  assert.deepEqual(loadChoices(), { camera: true, retention: -1 });
});

test("startup failures are reported and setup can finish with the original setting", async () => {
  await assert.rejects(finishSetup(draft, "off", async () => { throw new Error("Denied"); }), /Denied/);
  await assert.rejects(finishSetup(draft, "off", async () => "off"), /Startup change failed/);
  const result = await finishSetup({ ...draft, launch: false }, "off", doNotChangeStartup);
  assert.equal(result.notifications, false);
});
