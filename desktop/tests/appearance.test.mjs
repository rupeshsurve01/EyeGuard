import test from "node:test";
import assert from "node:assert/strict";
import { createAppearance } from "../src/lib/appearance.ts";

function setup(t, saved) {
  const host = new EventTarget();
  const media = new EventTarget();
  media.matches = true;
  host.matchMedia = query => {
    assert.equal(query, "(prefers-color-scheme: dark)");
    return media;
  };
  const dataset = {};
  host.document = { documentElement: { dataset } };
  const storage = {
    getItem: key => key === "blinksentry-appearance" ? saved ?? null : null,
    setItem(key, value) {
      assert.equal(key, "blinksentry-appearance");
      saved = value;
    },
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
  const controller = createAppearance(host);
  t.after(() => {
    controller.dispose();
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  });
  return {
    host, dataset, storage, controller,
    systemDark(value) {
      media.matches = value;
      media.dispatchEvent(new Event("change"));
    },
    externalChange(key, value) {
      saved = value;
      host.dispatchEvent(Object.assign(new Event("storage"), { key }));
    },
  };
}

test("first launch resolves the system appearance before render and follows changes", t => {
  const { controller, dataset, systemDark } = setup(t);
  assert.equal(controller.snapshot().mode, "system");
  assert.equal(dataset.theme, "dark");
  systemDark(false);
  assert.equal(dataset.theme, "light");
  controller.dispose();
  systemDark(true);
  assert.equal(dataset.theme, "light");
});

test("a manual choice survives restart and ignores Windows changes until System is selected", t => {
  const { host, controller, dataset, systemDark } = setup(t, "light");
  assert.equal(dataset.theme, "light");
  controller.select("dark");
  controller.dispose();
  systemDark(false);
  const restarted = createAppearance(host);
  assert.equal(restarted.snapshot().mode, "dark");
  systemDark(true);
  systemDark(false);
  assert.equal(dataset.theme, "dark");
  restarted.select("system");
  assert.equal(dataset.theme, "light");
  restarted.dispose();
});

test("other windows follow preference changes and resets, ignoring unrelated storage", t => {
  const { controller, dataset, externalChange } = setup(t, "bad-value");
  assert.equal(controller.snapshot().mode, "system");
  let updates = 0;
  const unsubscribe = controller.subscribe(() => updates++);
  externalChange("eyeguard-notifications", null);
  assert.equal(updates, 0);
  externalChange("blinksentry-appearance", "light");
  assert.equal(dataset.theme, "light");
  assert.equal(updates, 1);
  unsubscribe();
  externalChange(null, null);
  assert.equal(dataset.theme, "dark");
  assert.equal(updates, 1);
});

test("unavailable storage leaves appearance controls usable for the session", t => {
  const { storage, controller, dataset } = setup(t);
  storage.setItem = () => { throw Error("storage blocked"); };
  controller.select("light");
  assert.equal(dataset.theme, "light");
  assert.deepEqual(controller.snapshot(), { mode: "light", temporary: true });
});
