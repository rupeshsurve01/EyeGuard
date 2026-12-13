import type { Sample } from "../schemas/dataset.ts";

function waitFor(video: HTMLVideoElement, event: "loadeddata" | "seeked", signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const cleanup = new AbortController();
    const options = { once: true, signal: cleanup.signal };
    const timer = window.setTimeout(() => finish(new Error("Video decoding timed out.")), 15_000);
    function finish(error?: unknown) {
      window.clearTimeout(timer);
      cleanup.abort();
      if (error) reject(error);
      else resolve();
    }
    video.addEventListener(event, () => finish(), options);
    video.addEventListener("error", () => finish(new Error("Cannot decode this video. Try H.264 MP4 or VP8 WebM.")), options);
    signal.addEventListener("abort", () => finish(signal.reason), options);
  });
}

function frameInfo(video: HTMLVideoElement) {
  const frame = new VideoFrame(video);
  try {
    return { timeMs: frame.timestamp / 1000, durationMs: (frame.duration ?? 0) / 1000 };
  } finally {
    frame.close();
  }
}

export function frameTime(video: HTMLVideoElement) {
  return frameInfo(video).timeMs;
}

export async function openClip(video: HTMLVideoElement, file: File, signal: AbortSignal) {
  if (typeof VideoFrame === "undefined") throw new Error("Use a recent version of Edge or Chrome on localhost.");
  const url = URL.createObjectURL(file);
  const close = () => {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  };
  try {
    video.muted = true;
    video.preload = "auto";
    const loaded = waitFor(video, "loadeddata", signal);
    video.src = url;
    await loaded;
    if (!Number.isFinite(video.duration) || !video.videoWidth || video.duration <= 0) {
      throw new Error("Select a seekable video with a known duration.");
    }
    return { close, originMs: frameTime(video), durationMs: video.duration * 1000 };
  } catch (error) {
    close();
    throw error;
  }
}

export async function seek(video: HTMLVideoElement, timeMs: number, signal: AbortSignal) {
  const done = waitFor(video, "seeked", signal);
  video.currentTime = timeMs / 1000;
  await done;
}

export function replayPlan(sample: Pick<Sample, "durationMs" | "fps">, durationMs: number) {
  if (!(sample.fps >= 1 && sample.fps <= 240)) throw new Error("Check the recording FPS (1–240).");
  const stepMs = 1000 / sample.fps;
  if (!Number.isFinite(durationMs) || Math.abs(sample.durationMs - durationMs) > Math.max(5, stepMs)) {
    throw new Error("Duration does not match the labels. Check the clip and manifest.");
  }
  const slots = Math.max(1, Math.round(durationMs / stepMs));
  return { slots, stepMs };
}

// Seek while paused. A slow inference must never advance playback. Sample near the
// centre of each nominal frame, but measure time from the decoded presentation stamp.
export async function replay(file: File, sample: Sample, signal: AbortSignal,
  consume: (image: HTMLVideoElement, ms: number) => void,
  progress: (fraction: number) => void) {
  const video = document.createElement("video");
  const clip = await openClip(video, file, signal);
  try {
    const { slots, stepMs } = replayPlan(sample, clip.durationMs);
    let previous = -1, frames = 0, maxGapMs = 0, mismatchedDuration = false;
    for (let i = 0; i < slots; i++) {
      signal.throwIfAborted();
      if (i > 0) await seek(video, (i + 0.5) * stepMs, signal);
      const frame = frameInfo(video);
      // If available, decoder durations can expose undersampling (e.g. 60 FPS labelled as 30).
      if (frame.durationMs > 0 && Math.abs(frame.durationMs - stepMs) > Math.max(2, stepMs * 0.2)) {
        mismatchedDuration = true;
      }
      const ms = frame.timeMs - clip.originMs;
      if (ms < previous || ms < 0 || ms > sample.durationMs) throw new Error("Inconsistent video timestamps.");
      if (ms !== previous) {
        if (previous >= 0) maxGapMs = Math.max(maxGapMs, ms - previous);
        consume(video, ms);
        previous = ms;
        frames++;
      }
      progress((i + 1) / slots);
    }
    if (frames < 2) throw new Error("Could not decode distinct video frames.");
    maxGapMs = Math.max(maxGapMs, clip.durationMs - previous);
    return { frames, slots, maxGapMs, irregular: mismatchedDuration || frames !== slots || maxGapMs > 1.5 * stepMs };
  } finally {
    clip.close();
  }
}
