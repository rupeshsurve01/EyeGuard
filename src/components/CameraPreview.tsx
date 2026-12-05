import { useEffect, useRef, useState } from "react";

type CameraStatus = "off" | "starting" | "live";

export default function CameraPreview() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  // Invalidates requests that finish after Stop, navigation or unmount.
  const requestRef = useRef(0);
  const [status, setStatus] = useState<CameraStatus>("off");
  const [error, setError] = useState("");
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedCamera, setSelectedCamera] = useState("");

  useEffect(() => {
    let mounted = true;
    const devices = navigator.mediaDevices;
    async function refresh() {
      try {
        const list = await devices?.enumerateDevices();
        if (mounted)
          setCameras(
            (list ?? []).filter((device) => device.kind === "videoinput"),
          );
      } catch {
        // Start will report permission and device errors to the user.
      }
    }
    void refresh();
    devices?.addEventListener("devicechange", refresh);
    return () => {
      mounted = false;
      devices?.removeEventListener("devicechange", refresh);
    };
  }, []);

  function releaseCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }

  function stop() {
    requestRef.current += 1;
    releaseCamera();
    setStatus("off");
  }

  useEffect(
    () => () => {
      requestRef.current += 1;
      releaseCamera();
    },
    [],
  );

  async function start(cameraId = selectedCamera) {
    const request = ++requestRef.current;
    releaseCamera();
    setError("");
    setStatus("starting");
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          "Camera access is unavailable here. Open EyeGuard on localhost or in the desktop app.",
        );
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          ...(cameraId ? { deviceId: { exact: cameraId } } : {}),
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
      });
      if (request !== requestRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      // Permission reveals camera names that may be hidden before Start.
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (request !== requestRef.current) return;
        setCameras(devices.filter((device) => device.kind === "videoinput"));
      } catch {
        // The preview can still work if device enumeration is unavailable.
      }
      if (request !== requestRef.current) return;
      setSelectedCamera(
        stream.getVideoTracks()[0]?.getSettings().deviceId ?? cameraId,
      );
      const video = videoRef.current;
      if (!video)
        throw new Error("Camera preview is unavailable. Please try again.");
      video.srcObject = stream;
      await video.play();
      if (request !== requestRef.current) return;
      stream.getVideoTracks().forEach((track) => {
        track.onended = () => {
          if (request !== requestRef.current) return;
          stop();
          setError("The camera disconnected. Reconnect it and start again.");
        };
      });
      setStatus("live");
    } catch (cause) {
      if (request !== requestRef.current) return;
      releaseCamera();
      setStatus("off");
      const name = cause instanceof Error ? cause.name : "";
      setError(
        name === "NotAllowedError"
          ? "Camera permission was denied. Allow camera access in your browser or Windows settings, then try again."
          : name === "OverconstrainedError"
            ? "That camera is unavailable. Select another camera and try again."
            : name === "NotFoundError"
              ? "No webcam was found. Connect a camera and try again."
              : name === "NotReadableError"
                ? "The camera could not start. Close other apps using it and try again."
                : cause instanceof Error
                  ? cause.message
                  : "Unable to start the camera. Please try again.",
      );
    }
  }

  return (
    <section
      className="rounded-2xl border border-slate-800 bg-slate-900 p-6"
      aria-labelledby="camera-heading"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 id="camera-heading" className="text-lg font-semibold">
            Webcam preview
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Preview stays on this device. No video is recorded or uploaded.
          </p>
        </div>
        {status === "off" ? (
          <button
            onClick={() => void start()}
            className="rounded-lg bg-blue-600 px-4 py-2 font-medium hover:bg-blue-500"
          >
            Start camera
          </button>
        ) : (
          <button
            onClick={stop}
            className="rounded-lg bg-slate-700 px-4 py-2 font-medium hover:bg-slate-600"
          >
            {status === "starting" ? "Cancel" : "Stop camera"}
          </button>
        )}
      </div>
      <label className="mb-4 block text-sm text-slate-300">
        Camera
        <select
          value={selectedCamera}
          disabled={status === "starting"}
          onChange={(event) => {
            const id = event.target.value;
            setSelectedCamera(id);
            setError("");
            if (status === "live") void start(id);
          }}
          className="mt-2 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 disabled:opacity-50"
        >
          <option value="">System default camera</option>
          {cameras
            .filter((camera) => camera.deviceId)
            .map((camera, index) => (
              <option key={camera.deviceId} value={camera.deviceId}>
                {camera.label || `Camera ${index + 1}`}
              </option>
            ))}
        </select>
        <span className="mt-1 block text-xs text-slate-400">
          Choose your laptop webcam. Camera names may appear after you allow
          access.
        </span>
      </label>
      <div className="relative mx-auto aspect-video max-w-xl overflow-hidden rounded-xl bg-slate-950">
        <video
          ref={videoRef}
          muted
          playsInline
          className="h-full w-full -scale-x-100 object-contain"
          aria-label="Mirrored webcam preview"
        />
        {status !== "live" && (
          <div className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-slate-400">
            {status === "starting"
              ? "Waiting for camera permission and video…"
              : "Camera is off"}
          </div>
        )}
      </div>
      <p className="mt-3 text-sm text-slate-400" role="status">
        {status === "live"
          ? "Camera connected. Blink detection will be added next."
          : "Start the camera when you are ready."}
      </p>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-400">
          {error}
        </p>
      )}
    </section>
  );
}
