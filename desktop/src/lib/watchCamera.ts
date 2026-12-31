// Read camera frames independently of rendering. Windows can stop painting
// a minimised WebView, so animation callbacks alone cannot drive monitoring.
type Processor = new (options: { track: MediaStreamTrack; maxBufferSize: number }) => {
  readable: ReadableStream<VideoFrame>;
};

// Clearing pixels alone keeps the full-size drawing buffer attached to the DOM.
export function releaseCanvas(canvas: HTMLCanvasElement | null) {
  if (!canvas) return;
  if (canvas.width) canvas.width = 0;
  if (canvas.height) canvas.height = 0;
}

export function previewContext(canvas: HTMLCanvasElement | null, width: number, height: number) {
  if (!canvas || document.hidden || !canvas.getClientRects().length) {
    releaseCanvas(canvas);
    return null;
  }
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx?.clearRect(0, 0, width, height);
  return ctx;
}

// A hidden preview can stop repainting on older WebViews. Only count a
// sustained stall while the preview is visible or the track reports trouble.
export class VideoStall {
  private since?: number;

  reset() { this.since = undefined; }

  check(now: number, hidden: boolean, track?: Pick<MediaStreamTrack, "muted" | "readyState">) {
    if (hidden && !track?.muted && track?.readyState !== "ended") {
      this.reset();
      return false;
    }
    this.since ??= now;
    return now - this.since >= 10_000;
  }
}

// A detected face always gets the full stream, even when the keyboard is idle.
export class FaceSearch {
  private missingSince: number | null = null;
  private lastCheck = -Infinity;

  reset() {
    this.missingSince = null;
    this.lastCheck = -Infinity;
  }

  observe(now: number, found: boolean) {
    this.lastCheck = now;
    this.missingSince = found ? null : this.missingSince ?? now;
  }

  searching(now: number) {
    return this.missingSince !== null && now - this.missingSince >= 2000;
  }

  shouldProcess(now: number, calibrating: boolean) {
    return calibrating || !this.searching(now) || now - this.lastCheck >= 200;
  }
}

export function watchCamera(
  video: HTMLVideoElement,
  consume: (image: HTMLCanvasElement | HTMLVideoElement, seconds: number) => void,
  shouldProcess: () => boolean = () => true,
) {
  const Processor = (globalThis as typeof globalThis & { MediaStreamTrackProcessor?: Processor }).MediaStreamTrackProcessor;
  const track = (video.srcObject as MediaStream | null)?.getVideoTracks()[0];
  let stopped = false;
  let reader: ReadableStreamDefaultReader<VideoFrame> | undefined;
  let callback = 0;
  let interval: number | undefined;

  function fallback() {
    if (stopped) return;
    if (typeof video.requestVideoFrameCallback === "function") {
      callback = video.requestVideoFrameCallback((_, metadata) => {
        if (stopped) return;
        fallback();
        if (!video.paused && video.readyState >= 2 && shouldProcess()) consume(video, metadata.mediaTime);
      });
    } else {
      interval = window.setInterval(() => {
        if (!video.paused && video.readyState >= 2 && shouldProcess()) consume(video, video.currentTime);
      }, 16);
    }
  }

  async function read() {
    if (!Processor || !track) return fallback();
    const image = document.createElement("canvas");
    const ctx = image.getContext("2d", { alpha: false });
    if (!ctx) return fallback();
    try {
      reader = new Processor({ track, maxBufferSize: 1 }).readable.getReader();
      while (!stopped) {
        const { done, value } = await reader.read();
        if (done) break;
        try {
          if (stopped) return;
          if (!shouldProcess()) continue;
          if (image.width !== value.displayWidth) image.width = value.displayWidth;
          if (image.height !== value.displayHeight) image.height = value.displayHeight;
          ctx.drawImage(value, 0, 0);
          consume(image, value.timestamp / 1_000_000);
        } finally {
          value.close();
        }
      }
    } catch (error) {
      if (!stopped) console.warn("Using preview frames for blink monitoring", error);
    } finally {
      releaseCanvas(image);
      reader?.releaseLock();
      reader = undefined;
    }
    fallback();
  }

  void read();
  return () => {
    stopped = true;
    void reader?.cancel().catch(() => {});
    if (callback) video.cancelVideoFrameCallback(callback);
    window.clearInterval(interval);
  };
}
