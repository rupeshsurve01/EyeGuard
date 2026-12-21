import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

// Vite serves public/ during development and copies it to dist/ for Tauri.
// Keep the server's file access scoped to the desktop project.
const source = new URL("../../shared/models/face_landmarker.task", import.meta.url);
const target = new URL("../public/mediapipe/face_landmarker.task", import.meta.url);
const data = readFileSync(source);
const expected = readFileSync(new URL(source.href + ".sha256"), "utf8").split(" ")[0];
if (createHash("sha256").update(data).digest("hex") !== expected) {
  throw new Error("Shared face model checksum mismatch");
}
let staged;
try {
  staged = readFileSync(target);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
if (!staged || !data.equals(staged)) writeFileSync(target, data);
