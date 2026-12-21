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

// Some hardware decoders keep returning the previous VideoFrame timestamp
// after a paused seek. Keep the compositor's timestamp for that position only.
const presented = new WeakMap<HTMLVideoElement, { position: number; timeMs: number }>();

export function frameTime(video: HTMLVideoElement) {
  const displayed = presented.get(video);
  if (video.paused && displayed?.position === video.currentTime) return displayed.timeMs;
  return frameInfo(video).timeMs;
}

export async function openClip(video: HTMLVideoElement, file: File, signal: AbortSignal) {
  if (typeof VideoFrame === "undefined") throw new Error("Use a recent version of Edge or Chrome on localhost.");
  const url = URL.createObjectURL(file);
  const close = () => {
    presented.delete(video);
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

// Only interactive seeks use this check. Offline replay has no visible player.
export async function seekPreview(video: HTMLVideoElement, positionMs: number, signal: AbortSignal) {
  const before = frameInfo(video).timeMs;
  const usingDisplay = presented.has(video);
  presented.delete(video);
  if (!video.requestVideoFrameCallback) {
    await seek(video, positionMs, signal);
    return frameTime(video);
  }
  let callback = 0;
  let timer: number | undefined;
  const displayTime = new Promise<number>(resolve => {
    callback = video.requestVideoFrameCallback((_, frame) => resolve(frame.mediaTime * 1000));
  });
  try {
    await seek(video, positionMs, signal);
    const decoded = frameInfo(video).timeMs;
    if (!usingDisplay && decoded !== before) return decoded;
    // A real held frame may never be painted twice. Don't wait indefinitely.
    const stamp = await Promise.race([displayTime, new Promise<number>(resolve => {
      timer = window.setTimeout(() => resolve(decoded), 120);
    })]);
    signal.throwIfAborted();
    if (stamp !== decoded) presented.set(video, { position: video.currentTime, timeMs: stamp });
    return stamp;
  } finally {
    window.clearTimeout(timer);
    video.cancelVideoFrameCallback(callback);
  }
}

// A seek position can move while the decoded image stays the same. Use the
// presentation timestamp to recognise a new frame, even across a long hold.
export async function seekAdjacentFrame(
  current: { timeMs: number; durationMs: number; positionMs: number },
  durationMs: number, fps: number, direction: 1 | -1,
  readAt: (positionMs: number) => Promise<number>,
) {
  if (!(fps >= 1 && fps <= 240)) throw new Error("Check the recording FPS (1–240).");
  const nominal = 1000 / fps;
  const end = Math.max(0, durationMs - 0.1);
  const limit = direction === 1 ? end : 0;
  const clamp = (ms: number) => Math.min(end, Math.max(0, ms));
  const hint = Math.min(current.durationMs || nominal, nominal);
  const boundary = current.timeMs + (direction === 1 ? hint : 0);
  let near = clamp(current.positionMs);
  let target = clamp(boundary + direction * 1.25);
  let stride = 2;

  // Seek just inside the neighbouring frame. If the duration hint is short,
  // move the probe forward instead of requesting the very same time again.
  while (near !== limit) {
    if ((target - near) * direction <= 0) target = clamp(near + direction * stride);
    const stamp = await readAt(target);
    if ((stamp - current.timeMs) * direction > 0) {
      // Normal constant-rate clips need just one seek. If we overshot, narrow
      // the interval to the first timestamp change in the requested direction.
      const onBoundary = Math.abs(target - boundary) <= 1.5;
      if (onBoundary && (direction === -1 || (current.durationMs > 0 &&
          Math.abs(stamp - boundary) <= 1.5))) return true;
      let far = target;
      let last = target;
      while (Math.abs(far - near) > 1) {
        last = (near + far) / 2;
        if (((await readAt(last)) - current.timeMs) * direction > 0) far = last;
        else near = last;
      }
      if (last !== far) await readAt(far);
      return true;
    }
    near = target;
    stride *= 2;
  }
  return false;
}

export async function stepFrame(video: HTMLVideoElement, fps: number, direction: 1 | -1, signal: AbortSignal) {
  video.pause();
  if (video.seeking) await waitFor(video, "seeked", signal);
  const current = { timeMs: frameTime(video), durationMs: frameInfo(video).durationMs, positionMs: video.currentTime * 1000 };
  return seekAdjacentFrame(current, video.duration * 1000, fps, direction,
    position => seekPreview(video, position, signal));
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
