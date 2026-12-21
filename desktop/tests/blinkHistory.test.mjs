import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/lib/blinkHistory.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ES2020 },
}).outputText;
const { BlinkHistory, DistanceSession, closePercent, distanceTotal, rate, localDay, shiftDay } = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));

function storage() {
  const data = new Map();
  globalThis.localStorage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
  return data;
}

test("sessions accumulate locally and save only count and duration", () => {
  const data = storage();
  const date = new Date(2026, 11, 6, 12);
  for (let session = 0; session < 2; session++) {
    const store = new BlinkHistory();
    for (let i = 0; i < 300; i++) store.record(date, 100, i % 50 === 0);
    store.flush();
  }
  const day = new BlinkHistory().get(localDay(date));
  assert.deepEqual(day, { blinks: 12, ms: 60000 });
  assert.equal(rate(day), 12);
  assert.deepEqual(JSON.parse([...data.values()][0]), day);
});

test("local midnight splits time and assigns the blink to its completion date", () => {
  storage();
  const store = new BlinkHistory();
  const end = new Date(2027, 0, 1, 0, 0, 0, 30);
  store.record(end, 100, true);
  assert.equal(localDay(shiftDay(end, -1)), "2026-12-31");
  assert.deepEqual(store.get("2026-12-31"), { blinks: 0, ms: 70 });
  assert.deepEqual(store.get("2027-01-01"), { blinks: 1, ms: 30 });
});

test("missing tracking is distinct from a measured zero", () => {
  storage();
  const store = new BlinkHistory();
  const date = new Date(2026, 5, 10, 9);
  store.record(date, 0, true);
  store.record(date, 10000, true);
  const day = store.get(localDay(date));
  assert.equal(rate(day), null);
  for (let i = 0; i < 600; i++) store.record(date, 100, false);
  assert.equal(rate(day), 0);
});

test("failed storage does not interrupt monitoring", () => {
  storage();
  localStorage.setItem = () => { throw Error("storage unavailable"); };
  const store = new BlinkHistory();
  const date = new Date(2026, 6, 1, 10);
  store.record(date, 100, true);
  assert.equal(store.storageError, true);
  assert.equal(store.get(localDay(date)).blinks, 1);
});

test("distance history preserves blink-only days and distinguishes zero from missing", () => {
  const data = storage();
  const date = new Date(2026, 11, 12, 12);
  const key = localDay(date);
  data.set("eyeguard-history-v1-" + key, JSON.stringify({ blinks: 21, ms: 90000 }));
  const store = new BlinkHistory();
  assert.equal(closePercent(store.get(key).distance), null);
  const session = new DistanceSession();
  session.sample(0, date, 40, true, store);
  session.sample(100, date, 39.9, true, store);
  assert.equal(closePercent(store.get(key).distance), 0);
  session.sample(300, date, 20, true, store);
  store.flush();
  const day = new BlinkHistory().get(key);
  assert.deepEqual(day, { blinks: 21, ms: 90000, distance: { ms: 300, closeMs: 200 } });
});

test("held blink readings, inactive periods, frame gaps and restarts do not add time", () => {
  storage();
  const store = new BlinkHistory();
  const session = new DistanceSession();
  const date = new Date(2026, 11, 12, 10);
  const sample = (time, cm, active = true) => session.sample(time, date, cm, active, store);
  sample(0, 20);
  sample(100, undefined);
  sample(200, 20);
  sample(300, 20, false);
  sample(400, 20);
  sample(1000, 20);
  session.reset();
  sample(1100, 45);
  sample(1200, 45);
  assert.deepEqual(store.get(localDay(date)).distance, { ms: 100, closeMs: 0 });
});

test("distance totals split across midnight and survive relaunch without changing blink time", () => {
  storage();
  const store = new BlinkHistory();
  const end = new Date(2027, 0, 1, 0, 0, 0, 30);
  store.recordDistance(end, 100, true);
  store.record(end, 100, true);
  store.flush();
  const restored = new BlinkHistory();
  restored.recordDistance(new Date(end.getTime() + 100), 100, false);
  const days = [restored.get("2026-12-31"), restored.get("2027-01-01"), { blinks: 100, ms: 60000 }];
  assert.deepEqual(days[0], { blinks: 0, ms: 70, distance: { ms: 70, closeMs: 70 } });
  assert.deepEqual(days[1], { blinks: 1, ms: 30, distance: { ms: 130, closeMs: 30 } });
  assert.equal(closePercent(distanceTotal(days)), 50);
});

test("corrupt distance data cannot erase valid blink history", () => {
  const data = storage();
  data.set("eyeguard-history-v1-2026-12-12", JSON.stringify({
    blinks: 12, ms: 60000, distance: { ms: 500, closeMs: 600 },
  }));
  assert.deepEqual(new BlinkHistory().get("2026-12-12"), { blinks: 12, ms: 60000 });
});
