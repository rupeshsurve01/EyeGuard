import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import SmartBlinkReminder from "./SmartBlinkReminder";
import { useBlinkMonitor } from "../hooks/useBlinkMonitor";

type CameraStatus = "off" | "starting" | "live";

function BlinkCheck({ readTotal, incomplete }: { readTotal: () => number; incomplete: boolean }) {
  const [start, setStart] = useState<number | null>(null);
  const [result, setResult] = useState<number | null>(null);
  return (
    <div className="mt-4 rounded-xl border border-slate-700 p-4 text-sm">
      <h3 className="font-semibold">Check 10 blinks</h3>
      <p className="mt-1 text-slate-300">
        Count 10 natural blinks yourself, then finish. Keep the same sensitivity during the check.
      </p>
      <button type="button" className="mt-2 rounded-lg bg-slate-700 px-4 py-2"
        onClick={() => {
          if (start === null) {
            setStart(readTotal());
            setResult(null);
          } else {
            setResult(readTotal() - start);
            setStart(null);
          }
        }}>
        {start === null ? "Start check" : "Finish after 10 blinks"}
      </button>
      {result !== null && <p role="status" className="mt-2">
        You counted 10. EyeGuard counted {result}. {result === 10 ? "The totals match." :
          `Difference: ${Math.abs(result - 10)} ${result > 10 ? "extra" : "fewer"}.`}
        {" "}Matching totals can still hide missed or extra blinks.
      </p>}
      {incomplete && <p className="mt-2 text-amber-300">The last minute includes tracking gaps or calibration time.</p>}
    </div>
  );
}

export default function CameraPreview({ panel, isActive, notificationsEnabled }: { panel: HTMLDivElement | null; isActive: boolean; notificationsEnabled: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  // Invalidates requests that finish after Stop, camera change or unmount.
  const requestRef = useRef(0);
  const [status, setStatus] = useState<CameraStatus>("off");
  const [error, setError] = useState("");
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedCamera, setSelectedCamera] = useState("");
  const [threshold, setThreshold] = useState(() => {
    const saved = Number(localStorage.getItem("eyeguard-blink-threshold"));
    return saved >= 25 && saved <= 80 ? saved : 55;
  });
  const blink = useBlinkMonitor(videoRef, canvasRef, status === "live", threshold / 100, isActive);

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

  const releaseCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const stop = useCallback(() => {
    requestRef.current += 1;
    releaseCamera();
    setStatus("off");
  }, [releaseCamera]);

  useEffect(() => {
    if (!isTauri()) return;
    const listener = listen("tray-stop-camera", stop);
    return () => { void listener.then(unlisten => unlisten()); };
  }, [stop]);

  useEffect(() => {
    if (isTauri()) {
      void invoke("camera_status", { status }).catch(console.error);
    }
  }, [status]);

  useEffect(
    () => () => {
      requestRef.current += 1;
      releaseCamera();
    },
    [releaseCamera],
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
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 60 },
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
      {panel && createPortal(
        <div className="mx-4 mt-4 rounded-xl border border-slate-700 bg-slate-950/50 p-3 text-sm">
          <p className="flex items-center gap-2 font-medium">
            <span className={`h-2 w-2 rounded-full ${status === "live" ? "bg-teal-400" : "bg-slate-500"}`} />
            {status === "live" ? "Camera on" : status === "starting" ? "Connecting" : "Camera off"}
          </p>
          <p className="mt-1 text-xs text-slate-300">
            {error || (status === "live"
              ? blink.error || (blink.fps ? blink.total + " blinks · " + blink.fps + " fps" : blink.status)
              : "Start monitoring from any page.")}
          </p>
          <button type="button" onClick={status === "off" ? () => void start() : stop}
            className="mt-3 w-full rounded-lg bg-slate-700 px-3 py-2 font-medium hover:bg-slate-600">
            {status === "off" ? "Start camera" : status === "starting" ? "Cancel" : "Stop camera"}
          </button>
          <p className="mt-2 text-xs text-slate-400">Closing hides EyeGuard in the tray. The camera stays on until stopped. Right-click the tray icon to quit.</p>
        </div>, panel)}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 id="camera-heading" className="text-lg font-semibold">
            Blink monitoring
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Closing the window hides EyeGuard in the system tray. An active camera stays on.
            Right-click the tray icon to stop the camera or quit. Video stays on this device.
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
      <SmartBlinkReminder
        live={status === "live" && !blink.error}
        active={isActive}
        desktop={notificationsEnabled}
        calibrating={blink.setup.active}
        stats={blink.windowStats}
        sampledAt={blink.sampledAt}
        fps={blink.fps}
      />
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
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full -scale-x-100 object-contain"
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
          ? blink.status
          : "Start the camera when you are ready."}
      </p>
      {status === "live" && (
        <>
          {!blink.error && <div className="mt-4 rounded-xl border border-blue-800 p-4 text-sm">
            <h3 className="font-semibold">Personal blink calibration</h3>
            <p className="mt-1 text-slate-300">
              Sit at your usual distance. Blink naturally about five times over 12 seconds.
              Calibration blinks are excluded from your total. Settings last until the camera stops or changes.
            </p>
            <button type="button" disabled={!blink.fps}
              className="mt-3 rounded-lg bg-blue-600 px-4 py-2 disabled:opacity-50"
              onClick={() => blink.configure(blink.setup.active ? "cancel" : "start")}>
              {blink.setup.active ? "Cancel calibration" : blink.setup.calibrated ? "Calibrate again" : "Calibrate my blinks"}
            </button>
            {blink.setup.calibrated && !blink.setup.active &&
              <button type="button" className="ml-3 underline" onClick={() => blink.configure("reset")}>Remove calibration</button>}
            <p role="status" className="mt-2 text-blue-200">{blink.setup.message}</p>
          </div>}
          <div className="mt-3 rounded-xl bg-slate-950 p-4 text-sm">
            <label className="block font-medium" htmlFor="blink-threshold">
              Blink sensitivity
            </label>
            <input id="blink-threshold" type="range" min={25} max={80} step={5}
              disabled={blink.setup.active}
              className="mt-2 w-full accent-blue-500" value={105 - threshold}
              aria-valuetext={`Closure threshold ${threshold / 100}`}
              onChange={(event) => {
                const next = 105 - Number(event.target.value);
                setThreshold(next);
                localStorage.setItem("eyeguard-blink-threshold", String(next));
              }}
            />
            <div className="flex justify-between text-xs text-slate-400">
              <span>Fewer false counts</span><span>Catch weaker blinks</span>
            </div>
            <p className="mt-3 text-slate-300">
              Camera {blink.resolution || "-"} | Processed {blink.fps} fps | Peak closure (2 seconds) {blink.peak?.toFixed(2) ?? "-"} | Threshold {(threshold / 100).toFixed(2)}
            </p>
            <details className="mt-2 text-slate-300">
              <summary className="cursor-pointer">Blink diagnostics</summary>
              <p>Longest frame gap in the last 5 seconds: {blink.gap || "-"} ms</p>
              <p>Last detection event: {blink.decision || "Waiting for video"}</p>
              <p className="text-xs text-slate-400">A blink between frames may leave no event. Check these readings immediately after a missed blink.</p>
            </details>
            <p className="mt-2 text-slate-400">
              Look ahead for a few seconds so EyeGuard can learn your usual eyelid opening. If quick blinks are missed, check the processed frame rate and try more light from the front.
            </p>
            <button type="button" className="mt-2 text-blue-300 underline" onClick={() => {
              setThreshold(55);
              localStorage.removeItem("eyeguard-blink-threshold");
            }}>Reset sensitivity</button>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-4">
            <div className="rounded-xl bg-slate-950 p-4">
              <p className="text-sm text-slate-400">Blinks this session</p>
              <p className="mt-1 text-2xl font-semibold">{blink.total}</p>
            </div>
            <div className="rounded-xl bg-slate-950 p-4">
              <p className="text-sm text-slate-400">
                Blinks in the last 60 seconds
              </p>
              <p className="mt-1 text-2xl font-semibold">
                {blink.perMinute ?? "—"}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {blink.incomplete ? "Tracking gaps or calibration in the last minute. Some blinks may be missing."
                  : blink.perMinute === null ? "Collecting the first minute" : "Detected blinks"}
              </p>
            </div>
          </div>
          <p className="mt-3 text-xs text-slate-400">
            Counts reset when the camera stops or changes. The last-minute count
            appears after 60 seconds. Prototype — compare with a manual count.
          </p>
          {!blink.setup.active && !blink.error && <BlinkCheck readTotal={blink.readTotal} incomplete={blink.incomplete} />}
          {blink.error && (
            <p role="alert" className="mt-3 text-sm text-red-400">
              {blink.error}
            </p>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-400">
          {error}
        </p>
      )}
    </section>
  );
}
