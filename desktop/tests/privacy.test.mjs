import test from "node:test";
import assert from "node:assert/strict";
import { BlinkHistory, localDay, shiftDay, historyStore } from "../src/lib/blinkHistory.ts";
import { loadChoices, privacyKey, saveChoices } from "../src/lib/privacy.ts";
import { loadReminders, saveReminders } from "../src/config/reminders.ts";

const now = new Date(2027, 0, 4, 12);
const date = offset => localDay(shiftDay(now, offset));
const key = offset => "eyeguard-history-v1-" + date(offset);
const sample = JSON.stringify({ blinks: 10, ms: 90000 });
function storage() {
  const data = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      get length() { return data.size; },
      key: index => [...data.keys()][index] ?? null,
      getItem: k => data.get(k) ?? null,
      setItem: (k, v) => data.set(k, v),
      removeItem: k => data.delete(k),
    },
  });
  return data;
}

test("first launch and malformed preferences never opt in", () => {
  const data = storage();
  for (const raw of [null, "{", "{}", '{"camera":"yes","retention":7}', '{"camera":true,"retention":12}']) {
    if (raw) data.set(privacyKey, raw);
    assert.equal(loadChoices(), null);
  }
  historyStore.record(now, 120, true);
  historyStore.recordDistance(now, 120, true);
  historyStore.flush();
  assert.equal(data.has(key(0)), false);
});

test("camera and daily history choices persist independently", () => {
  storage();
  for (const camera of [false, true]) {
    for (const retention of [0, 7, 30, 90, -1]) {
      const choices = { camera, retention };
      assert.equal(saveChoices(choices), true);
      assert.deepEqual(loadChoices(), choices);
    }
  }
});

test("background camera consent requires a specific camera and is cleared on opt-out", () => {
  const data = storage();
  const active = { camera: true, retention: 0 };
  for (const startupCamera of [undefined, false, true, 1, "", " "]) {
    data.set(privacyKey, JSON.stringify({ ...active, startupCamera }));
    assert.deepEqual(loadChoices(), active);
  }
  const optIn = { ...active, startupCamera: "laptop" };
  assert.equal(saveChoices(optIn), true);
  assert.deepEqual(loadChoices(), optIn);
  assert.equal(saveChoices({ ...optIn, camera: false }), true);
  assert.deepEqual(loadChoices(), { camera: false, retention: 0 });
  assert.equal(data.get(privacyKey).includes("laptop"), false);
});

test("pausing history stops new recording and keeps existing summaries", () => {
  const data = storage();
  data.set(key(-365), sample);
  const store = new BlinkHistory();
  store.setRetention(0);
  store.record(now, 120, true);
  store.recordDistance(now, 120, true);
  store.flush();
  assert.equal(store.get(date(0)).blinks, 0);
  assert.equal(data.size, 1);
  assert.equal(data.get(key(-365)), sample);
});

test("retention includes today, handles year rollover and expires another day at midnight", () => {
  for (const days of [7, 30, 90]) {
    const data = storage();
    for (let day = -days - 1; day <= 0; day++) data.set(key(day), sample);
    const store = new BlinkHistory();
    store.get(date(-days));
    assert.equal(store.setRetention(days, now), true);
    assert.equal(data.size, days);
    assert.equal(store.get(date(-days)).blinks, 0);
    assert.equal(store.get(date(1 - days)).blinks, 10);
    store.prune(shiftDay(now, 1));
    assert.equal(data.has(key(1 - days)), false);
    assert.equal(data.has(key(2 - days)), true);
  }
});

test("deletion clears cached and pending summaries without touching preferences or reminders", () => {
  const data = storage();
  const keep = [privacyKey, "eyeguard-history-v1-settings", "eyeguard-reminders-v1", "eyeguard-smart-blink-times", "other"];
  for (const k of keep) data.set(k, "unchanged");
  data.set(key(-18), sample);
  const store = new BlinkHistory();
  store.record(now, 50, true);
  store.recordDistance(now, 50, true);
  assert.equal(store.clear(), true);
  store.flush();
  assert.deepEqual([...data.keys()], keep);
  assert.deepEqual(store.get(date(0)), { blinks: 0, ms: 0 });
  assert.equal(new BlinkHistory().get(date(-18)).blinks, 0);
  store.record(now, 100, true);
  assert.deepEqual(JSON.parse(data.get(key(0))), { blinks: 1, ms: 100 });
});

test("failed deletion reports a problem and can be retried", () => {
  const data = storage();
  data.set(key(-10), sample);
  const store = new BlinkHistory();
  localStorage.removeItem = () => { throw Error("blocked"); };
  assert.equal(store.setRetention(7, now), false);
  assert.equal(store.clear(), false);
  assert.equal(store.storageError, true);
  localStorage.removeItem = k => data.delete(k);
  assert.equal(store.clear(), true);
  assert.equal(data.size, 0);
  assert.equal(store.storageError, false);
});

test("quota failure removes an old permission when possible", () => {
  storage();
  saveChoices({ camera: true, retention: 30 });
  localStorage.setItem = () => { throw Error("quota"); };
  assert.equal(saveChoices({ camera: false, retention: 0 }), false);
  assert.equal(loadChoices(), null);
});

test("blocked storage leaves reminders usable and privacy choices unset", () => {
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw Error("denied"); } });
  assert.equal(loadChoices(), null);
  assert.equal(saveChoices({ camera: false, retention: 0 }), false);
  assert.doesNotThrow(() => saveReminders(loadReminders()));
  assert.equal(new BlinkHistory().clear(), false);
});
