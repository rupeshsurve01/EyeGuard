export type CameraState = {
  status: "off" | "starting" | "live" | "paused";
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
    case "NotReadableError": return "Close other apps using the camera and try again.";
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

  constructor(io: CameraIO) {
    this.io = io;
  }

  private release() {
    const stream = this.stream;
    this.stream = null;
    for (const track of stream?.getTracks() ?? []) {
      track.onended = null;
      track.stop();
    }
    const video = this.io.preview();
    if (video && video.srcObject === stream) video.srcObject = null;
  }

  private transition(status: CameraState["status"], error = "") {
    this.state = { status, request: this.state.request + 1, error };
    this.release();
    this.io.changed(this.state);
    return this.state.request;
  }

  stop = () => { this.transition("off"); };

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
    } else if (this.state.status === "paused") {
      void this.start(this.cameraId);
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
      const disconnected = () => this.fail(request, "The camera disconnected. Reconnect it and start again.");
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
    } catch (cause) {
      this.fail(request, cameraError(cause));
    }
  }
}
