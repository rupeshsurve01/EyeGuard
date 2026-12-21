import { readFileSync } from "node:fs";
import { validateDataset } from "./schemas/dataset.ts";

function readManifest(file) {
  if (!file) throw new Error("Usage: npm run eval:validate -- <manifest.json>");
  let raw;
  try {
    raw = readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  } catch {
    throw new Error("Cannot read the local manifest. Check the file path.");
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("Invalid JSON. Check the manifest syntax.");
  }
}

try {
  const { samples } = validateDataset(readManifest(process.argv[2]));
  console.log("Valid manifest with " + samples.length + " samples. Video files were not opened.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
