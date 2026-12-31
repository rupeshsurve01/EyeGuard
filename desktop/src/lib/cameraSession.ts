export type CameraState = {
  status: "off" | "starting" | "live" | "paused" | "interrupted";
  resumeAt?: number;
  request: number;
  error: string;
};

type CameraIO = {
  open: (cameraId: string) => Promise<MediaStream>;
  preview: () => HTMLVideoElement | null;
  changed: (state: CameraState) => void;
  connected: (cameraId: string) => void;
};

function cameraError(cause: unknown) {
  if (!(cause instanceof Error)) return "Unable to start the camera. Try again.";
  switch (cause.name) {
    case "NotAllowedError": return "Allow camera access in Windows or your browser, then try again.";
    case "OverconstrainedError": return "That camera is unavailable. Select another camera and try again.";
    case "NotFoundError": return "No webcam was found. Connect a camera and try again.";
    case "AbortError":
    case "NotReadableError": return "Camera unavailable. Close other apps using the camera and try again.";
    default: return cause.message || "Unable to start the camera. Try again.";
  }
}

export const cameraOff: CameraState = { status: "off", request: 0, error: "" };

// Each generation owns its permission request, playback promise and detector callbacks.
export class CameraSession {
  private io: CameraIO;
  private state = cameraOff;
  private cameraId = "";
  private locked = false;
  private stream: MediaStream | null = null;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(io: CameraIO) {
    this.io = io;
  }

  private release() {
    clearTimeout(this.timer);
    this.timer = undefined;
    const stream = this.stream;
    this.stream = null;
    for (const track of stream?.getTracks() ?? []) {
      track.onended = null;
      track.onmute = null;
      track.stop();
    }
    const video = this.io.preview();
    if (video && video.srcObject === stream) video.srcObject = null;
  }

  private transition(status: CameraState["status"], error = "", resumeAt?: number) {
    this.state = { status, request: this.state.request + 1, error, resumeAt };
    this.release();
    this.io.changed(this.state);
    return this.state.request;
  }

  stop = () => { this.transition("off"); };

  pause(minutes: number) {
    if (this.state.status !== "live" || ![15, 30, 60].includes(minutes)) return;
    const deadline = Date.now() + minutes * 60_000;
    const request = this.transition("paused", "", deadline);
    const check = () => {
      if (request !== this.state.request) return;
      const remaining = deadline - Date.now();
      if (remaining > 0) this.timer = setTimeout(check, remaining);
      else if (this.locked) this.transition("paused");
      else this.resume();
    };
    check();
  }

  resume = () => {
    if (this.locked || (this.state.status !== "paused" && this.state.status !== "interrupted")) return;
    if (!this.cameraId) {
      this.transition("off", "Select a camera and start monitoring again.");
      return;
    }
    void this.start(this.cameraId);
  };

  // Unexpected hardware interruptions require an explicit retry. Only a user
  // timer or a Windows lock should cause an automatic camera request.
  interrupt = (request: number, message: string) => {
    if (request === this.state.request && this.state.status === "live") {
      this.transition("interrupted", message);
    }
  };

  startAtSignIn(cameraId: string) {
    if (!cameraId || this.state.status !== "off") return;
    if (this.locked) {
      this.cameraId = cameraId;
      this.transition("paused");
    } else {
      void this.start(cameraId);
    }
  }

  fail = (request: number, message: string) => {
    if (request === this.state.request) this.transition("off", message);
  };

  setLocked(locked: boolean) {
    this.locked = locked;
    if (locked) {
      if (this.state.status === "live") this.transition("paused");
      else if (this.state.status === "starting") this.stop();
    } else if (this.state.status === "paused" && (this.state.resumeAt ?? 0) <= Date.now()) {
      this.resume();
    }
  }

  async start(cameraId: string) {
    if (this.locked) return;
    const request = this.transition("starting");
    try {
      const stream = await this.io.open(cameraId);
      if (request !== this.state.request) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      this.stream = stream;
      const track = stream.getVideoTracks()[0];
      const disconnected = () => {
        const message = "The camera disconnected. Reconnect it and try again.";
        if (this.state.status === "live") this.interrupt(request, message);
        else this.fail(request, message);
      };
      if (!track || track.readyState === "ended") return disconnected();
      track.onended = disconnected;
      const video = this.io.preview();
      if (!video) throw new Error("Camera preview is unavailable. Try again.");
      video.srcObject = stream;
      const playback = video.play();
      // A tray-only launch can defer the first painted frame until the user
      // opens the window. watchCamera can read directly from the live track.
      if (video.ownerDocument?.hidden && "MediaStreamTrackProcessor" in globalThis) {
        void playback.catch(cause => this.fail(request, cameraError(cause)));
      } else {
        await playback;
      }
      if (request !== this.state.request) return;
      this.cameraId = track.getSettings().deviceId || cameraId;
      this.io.connected(this.cameraId);
      this.state = { status: "live", request, error: "" };
      this.io.changed(this.state);
      track.onmute = () => this.interrupt(request, "The camera stopped sending video. Close other apps using it, then retry.");
    } catch (cause) {
      this.fail(request, cameraError(cause));
    }
  }
}
