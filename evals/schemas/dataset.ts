export interface Interval {
  startMs: number;
  endMs: number;
}

export interface Sample {
  id: string;
  participantId: string;
  cameraId: string;
  split: "development" | "held-out";
  role: "calibration" | "evaluation";
  calibrationId?: string;
  video: string;
  durationMs: number;
  fps: number;
  horizontalFovDeg?: number;
  lighting: "low" | "normal" | "bright" | "mixed";
  glasses: boolean;
  conditions?: string[];
  blinks?: Interval[];
  distances?: (Interval & { cm: number })[];
  presence?: (Interval & { present: boolean })[];
}

export interface Dataset {
  schemaVersion: 1;
  datasetVersion: string;
  samples: Sample[];
}

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

function fields(value: unknown, allowed: string[], path: string): asserts value is Record<string, unknown> {
  check(value && typeof value === "object" && !Array.isArray(value), path + " must be an object");
  for (const key of Object.keys(value)) {
    check(allowed.includes(key), path + "." + key + " is unknown");
  }
}

function validId(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(value);
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

// A missing label track is unmeasured. An empty blink track means reviewed, no blinks.
function validateTrack(track: unknown, kind: string, durationMs: number, path: string) {
  if (track === undefined) return;
  check(Array.isArray(track), path + " must be an array");
  const keys = ["startMs", "endMs"];
  if (kind === "distances") keys.push("cm");
  if (kind === "presence") keys.push("present");
  let lastEnd = 0;
  for (const [index, row] of track.entries()) {
    const at = path + "[" + index + "]";
    fields(row, keys, at);
    const { startMs, endMs } = row;
    check(finite(startMs) && finite(endMs) && startMs >= lastEnd &&
      endMs > startMs && endMs <= durationMs, at + " must be ordered, non-overlapping and within the clip");
    if (kind === "distances") check(finite(row.cm) && row.cm > 0, at + " needs positive cm");
    if (kind === "presence") check(typeof row.present === "boolean", at + " needs boolean present");
    lastEnd = endMs;
  }
}

const sampleFields: (keyof Sample)[] = [
  "id", "participantId", "cameraId", "split", "role", "calibrationId", "video",
  "durationMs", "fps", "horizontalFovDeg", "lighting", "glasses", "conditions",
  "blinks", "distances", "presence",
];

function validateSample(s: unknown, path: string): asserts s is Sample {
  fields(s, sampleFields, path);
  for (const key of ["id", "participantId", "cameraId"]) {
    check(validId(s[key]), path + "." + key + " needs a short anonymous ID");
  }
  check(s.split === "development" || s.split === "held-out", path + ".split is invalid");
  check(s.role === "calibration" || s.role === "evaluation", path + ".role is invalid");
  if (s.calibrationId !== undefined) {
    check(s.role === "evaluation" && validId(s.calibrationId), path + ".calibrationId is invalid");
  }

  // Relative, portable file names only. No URLs, UNC paths, drive letters or parent directories.
  check(typeof s.video === "string" && s.video.split("/").every(part =>
    /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(part) && !part.endsWith(".")) &&
    /\.(mp4|webm|mov|avi|mkv)$/i.test(s.video), path + ".video needs a relative video path");
  check(finite(s.durationMs) && s.durationMs > 0, path + ".durationMs must be positive");
  check(finite(s.fps) && s.fps > 0, path + ".fps must be positive");
  if (s.horizontalFovDeg !== undefined) {
    check(finite(s.horizontalFovDeg) && s.horizontalFovDeg >= 30 && s.horizontalFovDeg <= 110,
      path + ".horizontalFovDeg must be between 30 and 110");
  }
  check(typeof s.lighting === "string" && ["normal", "low", "bright", "mixed"].includes(s.lighting),
    path + ".lighting is invalid");
  check(typeof s.glasses === "boolean", path + ".glasses must be boolean");
  if (s.conditions !== undefined) {
    check(Array.isArray(s.conditions) && s.conditions.every(validId), path + ".conditions needs short tags");
  }

  for (const kind of ["blinks", "distances", "presence"]) {
    validateTrack(s[kind], kind, s.durationMs, path + "." + kind);
  }
  if (s.role === "evaluation") {
    check(s.blinks !== undefined || (Array.isArray(s.distances) && s.distances.length) ||
      (Array.isArray(s.presence) && s.presence.length), path + " needs at least one reviewed track");
  }
}

export function validateDataset(data: unknown): Dataset {
  fields(data, ["schemaVersion", "datasetVersion", "samples"], "dataset");
  check(data.schemaVersion === 1, "Unsupported schemaVersion");
  check(validId(data.datasetVersion), "Invalid datasetVersion");
  check(Array.isArray(data.samples) && data.samples.length, "Expected a non-empty samples array");
  const byId = new Map<string, Sample>();
  const videos = new Set<string>();
  for (const [i, sample] of data.samples.entries()) {
    const path = "samples[" + i + "]";
    validateSample(sample, path);
    const absent = sample.presence?.filter(interval => !interval.present) ?? [];
    for (const kind of ["blinks", "distances"] as const) {
      for (const label of sample[kind] ?? []) {
        check(!absent.some(gap => gap.startMs < label.endMs && label.startMs < gap.endMs),
          path + "." + kind + " overlaps a labelled absence");
      }
    }
    check(!byId.has(sample.id), path + " has a duplicate ID");
    check(!videos.has(sample.video.toLowerCase()), path + " reuses a video");
    byId.set(sample.id, sample);
    videos.add(sample.video.toLowerCase());
  }
  for (const sample of byId.values()) {
    if (!sample.calibrationId) continue;
    const source = byId.get(sample.calibrationId);
    check(source?.role === "calibration" && source.split === sample.split &&
      source.participantId === sample.participantId && source.cameraId === sample.cameraId,
      sample.id + " needs a separate calibration clip for the same split, participant and camera");
  }
  return { schemaVersion: 1, datasetVersion: data.datasetVersion, samples: [...byId.values()] };
}
