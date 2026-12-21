import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

const model = new URL("../../shared/models/face_landmarker.task", import.meta.url);

test("the shared offline model matches its recorded checksum", () => {
  const digest = createHash("sha256").update(readFileSync(model)).digest("hex");
  assert.equal(digest, readFileSync(new URL(model.href + ".sha256"), "utf8").split(" ")[0]);
});

test("desktop staging rejects corrupt input and restores stale copies", async t => {
  const root = mkdtempSync(join(tmpdir(), "eyeguard-model-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const folder of ["shared/models", "desktop/scripts", "desktop/public/mediapipe"]) {
    mkdirSync(join(root, folder), { recursive: true });
  }
  const source = join(root, "shared/models/face_landmarker.task");
  const output = join(root, "desktop/public/mediapipe/face_landmarker.task");
  const script = join(root, "desktop/scripts/stage-model.mjs");
  copyFileSync(new URL("../scripts/stage-model.mjs", import.meta.url), script);
  copyFileSync(new URL(model.href + ".sha256"), source + ".sha256");
  writeFileSync(source, "invalid");
  await assert.rejects(import(pathToFileURL(script).href + "?invalid"), /checksum mismatch/);
  copyFileSync(model, source);
  await import(pathToFileURL(script).href + "?clean");
  assert.deepEqual(readFileSync(output), readFileSync(model));
  writeFileSync(output, "stale");
  await import(pathToFileURL(script).href + "?stale");
  assert.deepEqual(readFileSync(output), readFileSync(model));
});
