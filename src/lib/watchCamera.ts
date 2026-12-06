// Read camera frames independently of rendering. Windows can stop painting
// a minimised WebView, so animation callbacks alone cannot drive monitoring.
type Processor = new (options: { track: MediaStreamTrack; maxBufferSize: number }) => {
  readable: ReadableStream<VideoFrame>;
};

export function watchCamera(
  video: HTMLVideoElement,
  consume: (image: HTMLCanvasElement | HTMLVideoElement, seconds: number) => void,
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
        if (!video.paused && video.readyState >= 2) consume(video, metadata.mediaTime);
      });
    } else {
      interval = window.setInterval(() => {
        if (!video.paused && video.readyState >= 2) consume(video, video.currentTime);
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
