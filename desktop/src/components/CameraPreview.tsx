import ViewingDistance, { DistanceSettings } from "./ViewingDistance";
import { loadOptions, settingsKey } from "../lib/distanceReminder";
import { DEFAULT_HORIZONTAL_FOV } from "../lib/viewingDistance";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import SmartBlinkReminder, { blinkKey, recoveryKey } from "./SmartBlinkReminder";
import { useBlinkMonitor } from "../hooks/useBlinkMonitor";

type CameraStatus = "off" | "starting" | "live";

export default function CameraPreview({
  panel,
  isActive,
  reportFace,
  notificationsEnabled,
}: {
  panel: HTMLDivElement | null;
  isActive: boolean;
  reportFace: (at: number | null) => void;
  notificationsEnabled: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  // Invalidates requests that finish after Stop, camera change or unmount.
  const requestRef = useRef(0);
  const [status, setStatus] = useState<CameraStatus>("off");
  const [error, setError] = useState("");
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedCamera, setSelectedCamera] = useState("");
  const [cameraAngles, setCameraAngles] = useState<Record<string, number>>(
    () => {
      try {
        const saved = JSON.parse(
          localStorage.getItem("eyeguard-camera-angles-v1") ?? "{}",
        );
        if (!saved || typeof saved !== "object" || Array.isArray(saved))
          return {};
        return Object.fromEntries(
          Object.entries(saved).filter(
            ([, v]) =>
              typeof v === "number" &&
              Number.isInteger(v) &&
              v >= 30 &&
              v <= 110,
          ),
        ) as Record<string, number>;
      } catch {
        return {};
      }
    },
  );
  const cameraFov = cameraAngles[selectedCamera] ?? null;
  function saveCameraAngle(value: number | null) {
    const next = { ...cameraAngles };
    if (value === null) delete next[selectedCamera];
    else next[selectedCamera] = value;
    setCameraAngles(next);
    try {
      localStorage.setItem("eyeguard-camera-angles-v1", JSON.stringify(next));
    } catch {
      /* Use for this session. */
    }
  }
  const [threshold, setThreshold] = useState(() => {
    const saved = Number(localStorage.getItem("eyeguard-blink-threshold"));
    return saved >= 25 && saved <= 80 ? saved : 55;
  });
  const [distanceOptions, setDistanceOptions] = useState(loadOptions);
  const [smartEnabled, setSmartEnabled] = useState(() => localStorage.getItem(blinkKey) !== "false");
  const [celebrate, setCelebrate] = useState(() => localStorage.getItem(recoveryKey) === "true");
  function saveDistanceOptions(next: typeof distanceOptions) {
    setDistanceOptions(next);
    try {
      localStorage.setItem(settingsKey, JSON.stringify(next));
    } catch { /* Use for this session. */ }
  }
  const [denoise, setDenoise] = useState(false);
  const blink = useBlinkMonitor(
    videoRef,
    canvasRef,
    status === "live",
    threshold / 100,
    isActive,
    cameraFov ?? DEFAULT_HORIZONTAL_FOV,
    distanceOptions, notificationsEnabled, reportFace, denoise,
  );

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
    return () => {
      void listener.then((unlisten) => unlisten());
    };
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

  const live = status === "live" && !blink.error;
  const stats = blink.windowStats;
  const remaining = 300 - stats.seconds;
  const near = live && (blink.distance.estimateCm ?? Infinity) < distanceOptions.near;

  return (
    <section
      className="monitor rounded-2xl border border-slate-800 bg-slate-900 p-6"
      aria-labelledby="camera-heading"
    >
      {panel &&
        createPortal(
          <div className="mx-4 mt-4 rounded-xl border border-slate-700 bg-slate-950/50 p-3 text-sm">
            <p className="flex items-center gap-2 font-medium">
              <span
                className={`h-2 w-2 rounded-full ${status === "live" ? "bg-teal-400" : "bg-slate-500"}`}
              />
              {status === "live"
                ? "Camera on"
                : status === "starting"
                  ? "Connecting"
                  : "Camera off"}
            </p>
            <p className="mt-1 text-xs text-slate-300">
              {error ||
                (status === "live"
                  ? blink.error ||
                    (blink.fps ? blink.total + " session blinks" : blink.status)
                  : "Start monitoring from any page.")}
            </p>
            <button
              type="button"
              onClick={status === "off" ? () => void start() : stop}
              className="mt-3 w-full rounded-lg bg-slate-700 px-3 py-2 font-medium hover:bg-slate-600"
            >
              {status === "off"
                ? "Start camera"
                : status === "starting"
                  ? "Cancel"
                  : "Stop camera"}
            </button>
            <p className="mt-2 text-xs text-slate-400">
              Closing hides EyeGuard in the tray. The camera stays on until
              stopped. Right-click the tray icon to quit.
            </p>
          </div>,
          panel,
        )}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 id="camera-heading" className="text-lg font-semibold">
            Camera preview
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Processed locally on your device.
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
      <div className="viewfinder relative overflow-hidden">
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
          <div className="standby">
            <div className="webcam-art" aria-hidden="true">
              <i />
            </div>
            <span>
              {status === "starting"
                ? "Waiting for camera permission and video…"
                : "Camera is off"}
            </span>
          </div>
        )}
      </div>
      <p className="feed-status" role="status">
        {status === "live" ? blink.status : "Camera standby"}
      </p>
      <div className="monitor-readings">
        <div>
          <small>Session blinks</small>
          <strong>{status === "live" ? blink.total : "—"}</strong>
        </div>
        <div>
          <small>Last minute</small>
          <strong>
            {blink.perMinute ?? "—"}
            <em> blinks</em>
          </strong>
        </div>
        <div>
          <small>5-min average</small>
          <strong>
            {live && stats.average !== null ? stats.average.toFixed(1) : "–"}
            {live && stats.average !== null && <em> blinks/min</em>}
            {live && stats.reliable && remaining > 0 && (
              <em> {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")} left</em>
            )}
          </strong>
        </div>
      </div>
      <div className="monitor-summary">
        <ViewingDistance reading={blink.distance} live={live} />
        <div className="reminder-controls">
          <div>
            <label className="reminder-toggle">
              <input type="checkbox" checked={distanceOptions.enabled}
                onChange={e => saveDistanceOptions({ ...distanceOptions, enabled: e.target.checked })} />
              Remind me when I sit too close
            </label>
            {live && distanceOptions.enabled && (
              <p className="reminder-feedback">{near ? blink.distanceStatus : null}</p>
            )}
          </div>
          <SmartBlinkReminder
            enabled={smartEnabled}
            celebrate={celebrate}
            onToggle={enabled => {
              setSmartEnabled(enabled);
              localStorage.setItem(blinkKey, String(enabled));
            }}
            live={live}
            active={isActive}
            desktop={notificationsEnabled}
            calibrating={blink.setup.active}
            stats={stats}
            sampledAt={blink.sampledAt}
            fps={blink.fps}
          />
        </div>
        {!notificationsEnabled && (smartEnabled || distanceOptions.enabled) && (
          <p className="reminder-feedback">Reminders appear inside EyeGuard only.</p>
        )}
      </div>
      <details className="device">
        <summary>Camera &amp; reminder settings</summary>
        <div className="device-options">
          <label>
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
          </label>
          <DistanceSettings options={distanceOptions} onOptions={saveDistanceOptions}
            fov={cameraFov} onFov={saveCameraAngle} />
        </div>
        {smartEnabled && (
          <label className="reminder-toggle mt-4">
            <input type="checkbox" checked={celebrate} onChange={e => {
              setCelebrate(e.target.checked);
              localStorage.setItem(recoveryKey, String(e.target.checked));
            }} />
            Notify me when my blink rate recovers
          </label>
        )}
        {live && (
          <>
            <div className="mt-4 text-sm">
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={denoise}
                  disabled={blink.setup.active}
                  onChange={event => setDenoise(event.target.checked)}
                />
                Reduce low-light noise
              </label>
            </div>
            <div className="mt-4 text-sm">
              <p>
                Blink naturally about five times during the 12-second calibration.
              </p>
              <button
                type="button"
                disabled={!blink.fps}
                className="mt-3 rounded-lg bg-blue-600 px-4 py-2 disabled:opacity-50"
                onClick={() =>
                  blink.configure(blink.setup.active ? "cancel" : "start")
                }
              >
                {blink.setup.active
                  ? "Cancel calibration"
                  : blink.setup.calibrated
                    ? "Calibrate again"
                    : "Calibrate"}
              </button>
              {blink.setup.calibrated && !blink.setup.active && (
                <button
                  type="button"
                  className="ml-3 underline"
                  onClick={() => blink.configure("reset")}
                >
                  Remove calibration
                </button>
              )}
              <p role="status" className="mt-2 text-blue-200">
                {blink.setup.message}
              </p>
            </div>
            <div className="mt-4 max-w-md border-t border-slate-800 pt-2 text-sm">
              <label className="block font-medium" htmlFor="blink-threshold">
                Blink sensitivity
              </label>
              <input
                id="blink-threshold"
                type="range"
                min={25}
                max={80}
                step={5}
                disabled={blink.setup.active}
                className="mt-2 w-full accent-blue-500"
                value={105 - threshold}
                aria-valuetext={`Sensitivity ${(80 - threshold) / 5 + 1} of 12`}
                onChange={(event) => {
                  const next = 105 - Number(event.target.value);
                  setThreshold(next);
                  localStorage.setItem(
                    "eyeguard-blink-threshold",
                    String(next),
                  );
                }}
              />
              <div className="flex justify-between text-xs text-slate-400">
                <span>Less sensitive</span>
                <span>More sensitive</span>
              </div>
              <button
                type="button"
                className="mt-2 text-blue-300 underline"
                onClick={() => {
                  setThreshold(55);
                  localStorage.removeItem("eyeguard-blink-threshold");
                }}
              >
                Reset sensitivity
              </button>
            </div>
          </>
        )}
      </details>
      {blink.error && status === "live" && (
        <p role="alert" className="mt-3 text-sm text-red-400">{blink.error}</p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-400">
          {error}
        </p>
      )}
    </section>
  );
}
