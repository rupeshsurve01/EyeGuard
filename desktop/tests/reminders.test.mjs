import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/config/reminders.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ES2020 },
}).outputText;
const { elapsed, loadReminders, saveReminders } = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
test("existing switches migrate and custom settings survive restart without timer offsets", () => {
  const data = new Map([["eyeguard-reminder-1", "false"]]);
  Object.defineProperty(globalThis, "localStorage", {configurable:true, value:{
    getItem: k => data.get(k) ?? null, setItem: (k,v) => data.set(k,v)
  }});
  const list = loadReminders();
  assert.equal(list[0].enabled, false);
  const custom = {...list[1], id: 5, title: "Posture", interval: 12};
  saveReminders([...list, {...custom, startSeconds: 120}]);
  assert.deepEqual(loadReminders().at(-1), custom);
  saveReminders(list);
  assert.deepEqual(loadReminders(), list);
});
test("custom timers start on creation and eye breaks use continuous time", () => {
  const clock = { activeSeconds: 480, sessionSeconds: 45 };
  assert.equal(elapsed({id: 5, startSeconds: 420}, clock), 60);
  assert.equal(elapsed({id: 1, startSeconds: 15}, clock), 30);
  assert.equal(elapsed({id: 1, startSeconds: 60}, clock), 0);
});
