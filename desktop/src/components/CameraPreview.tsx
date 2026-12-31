import Icon from "./Icon";
import ViewingDistance, { DistanceSettings } from "./ViewingDistance";
import { loadOptions, settingsKey } from "../lib/distanceReminder";
import { DEFAULT_HORIZONTAL_FOV } from "../lib/viewingDistance";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import SmartBlinkReminder, { blinkKey, recoveryKey } from "./SmartBlinkReminder";
import { useBlinkMonitor } from "../hooks/useBlinkMonitor";
import { readSetting, saveSetting } from "../lib/privacy";
import { CameraSession, cameraOff } from "../lib/cameraSession";
import { usePrivacy } from "./Privacy";
import { backgroundLaunch, takeStartupCamera } from "../startup";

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
  const [{ status, request, error, resumeAt }, setCamera] = useState(cameraOff);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedCamera, setSelectedCamera] = useState("");
  const [ready, setReady] = useState(!isTauri());
  const [sessionError, setSessionError] = useState("");
  const { setTestedCamera } = usePrivacy();
  const [camera] = useState(() => new CameraSession({
    preview: () => videoRef.current,
    changed: setCamera,
    connected: id => {
      setSelectedCamera(id);
      setTestedCamera(id);
    },
    open: async cameraId => {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera access is unavailable. Open BlinkSentry on localhost or in the desktop app.");
      }
      return navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          ...(cameraId ? { deviceId: { exact: cameraId } } : {}),
          width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 },
        },
      });
    },
  }));
  const stop = camera.stop;
  const start = (id = selectedCamera) => camera.start(id);
  const [cameraAngles, setCameraAngles] = useState<Record<string, number>>(
    () => {
      try {
        const saved = JSON.parse(
          readSetting("eyeguard-camera-angles-v1") ?? "{}",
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
    saveSetting("eyeguard-camera-angles-v1", JSON.stringify(next));
  }
  const [threshold, setThreshold] = useState(() => {
    const saved = Number(readSetting("eyeguard-blink-threshold"));
    return saved >= 25 && saved <= 80 ? saved : 55;
  });
  const [distanceOptions, setDistanceOptions] = useState(loadOptions);
  const [smartEnabled, setSmartEnabled] = useState(() => readSetting(blinkKey) !== "false");
  const [celebrate, setCelebrate] = useState(() => readSetting(recoveryKey) === "true");
  function saveDistanceOptions(next: typeof distanceOptions) {
    setDistanceOptions(next);
    saveSetting(settingsKey, JSON.stringify(next));
  }
  const [denoise, setDenoise] = useState(false);
  const blink = useBlinkMonitor(
    videoRef,
    canvasRef,
    status === "live" ? request : null,
    camera.fail,
    camera.interrupt,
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
  }, [status]);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let receivedLockEvent = false;
    const cleanups: (() => void)[] = [];
    function subscribe(unlisten: () => void) {
      if (disposed) unlisten();
      else cleanups.push(unlisten);
    }
    async function connect() {
      await Promise.all([
        listen("tray-stop-camera", () => {
          if (disposed) return;
          takeStartupCamera();
          stop();
        }).then(subscribe),
        listen<number>("tray-pause-camera", ({ payload }) => {
          if (!disposed) camera.pause(payload);
        }).then(subscribe),
        listen("tray-resume-camera", () => {
          if (!disposed) camera.resume();
        }).then(subscribe),
        listen<boolean>("session-locked", ({ payload }) => {
          if (disposed) return;
          receivedLockEvent = true;
          camera.setLocked(payload);
        }).then(subscribe),
      ]);
      const [locked, background] = await Promise.all([invoke<boolean>("session_locked"), backgroundLaunch]);
      if (disposed) return;
      if (!receivedLockEvent) camera.setLocked(locked);
      setReady(true);
      const id = takeStartupCamera();
      if (background && id) camera.startAtSignIn(id);
    }
    void connect().catch(() => {
      if (!disposed) setSessionError("Unable to monitor Windows lock events. Restart BlinkSentry to retry.");
    });
    return () => {
      disposed = true;
      cleanups.forEach(unlisten => unlisten());
    };
  }, [camera, stop]);

  useEffect(() => {
    const trayStatus = resumeAt ? "timed" : status === "off" && (error || sessionError) ? "failed" : status;
    if (isTauri()) void invoke("camera_status", { status: trayStatus }).catch(console.error);
  }, [status, error, sessionError, resumeAt]);

  useEffect(() => () => {
    stop();
    if (isTauri()) void invoke("camera_status", { status: "off" }).catch(console.error);
  }, [stop]);

  const live = status === "live";
  const paused = status === "paused";
  const interrupted = status === "interrupted";
  const resumeTime = resumeAt && new Date(resumeAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const standby = resumeTime ? `Paused until ${resumeTime}`
    : interrupted ? "Camera interrupted" : paused ? "Paused until unlock" : "Camera off";
  const stats = blink.windowStats;
  const remaining = 300 - stats.seconds;
  const near = live && (blink.distance.estimateCm ?? Infinity) < distanceOptions.near;

  const starting = status === "starting";
  const action = status === "off" ? "Start camera" : starting ? "Cancel" : "Stop camera";
  const caption = live ? "Camera on" : starting ? "Connecting" : standby;
  const control = (
    <button type="button" className="camera-button" disabled={!ready}
      onClick={status === "off" ? () => void start() : stop}>
      <Icon name={status === "off" ? "camera" : "stop"} size={17}/>{action}
    </button>
  );
  const previewControl = resumeTime || interrupted ? (
    <button type="button" className="camera-button" disabled={!ready} onClick={camera.resume}>
      <Icon name="camera" size={17}/>{interrupted ? "Retry camera" : "Resume now"}
    </button>
  ) : control;
  const message = sessionError || error;
  return (
    <section className="monitor" aria-label="Eye monitoring">
      {panel && createPortal(
        <div className="quick-camera">
          <strong><i className="status-dot" data-live={live}/>{caption}</strong>
          {message ? <p role="alert">{message}</p> : live && <p>{blink.fps ? blink.total + " session blinks" : blink.status}</p>}
          {control}
        </div>, panel)}
      <div className="monitor-top">
        <div className="viewfinder" data-live={live}>
          <video ref={videoRef} muted playsInline aria-label="Mirrored webcam preview"/>
          <canvas ref={canvasRef} aria-hidden="true"/>
          <span className="camera-badge"><i className="status-dot" data-live={live}/>{caption}</span>
          <div className="camera-bottom">
            <div className="camera-description" role="status">
              {live ? blink.status : starting ? "Waiting for camera permission…" :
                interrupted ? "Monitoring paused. Camera released." :
                resumeTime ? "Camera off. Choose Stop camera to cancel the timer." :
                paused ? "Monitoring resumes when Windows unlocks." :
                <><Icon name="shield" size={16}/>Processed on this device</>}
            </div>
            {previewControl}
          </div>
        </div>
        <section className="surface readings" aria-labelledby="readings-heading">
          <h2 id="readings-heading">Blink activity</h2>
          <div className="reading"><span className="glyph"><Icon name="eye"/></span>
            <span>Session blinks</span><strong>{live ? blink.total.toLocaleString() : "—"}</strong></div>
          <div className="reading"><span className="glyph mint"><Icon name="clock"/></span>
            <span>Last minute</span><strong>{live ? blink.perMinute ?? "—" : "—"}</strong></div>
          <div className="reading"><span className="glyph violet"><Icon name="pulse"/></span>
            <span>5-min average<small>{live && stats.reliable && remaining > 0
              ? Math.floor(remaining / 60) + ":" + String(remaining % 60).padStart(2, "0") + " left"
              : "Blinks per minute"}</small></span>
            <strong>{live && stats.average !== null ? stats.average.toFixed(1) : "—"}</strong></div>
        </section>
      </div>
      {message && <p className="notice" role="alert">{message}</p>}
      <div className="monitor-lower" data-live={live}>
        <ViewingDistance reading={blink.distance} live={live} />
        <section className="surface reminder-controls" aria-label="Camera reminders">
          <h2>Smart reminders</h2>
          <div>
            <label className="reminder-toggle">
              <input type="checkbox" checked={distanceOptions.enabled}
                onChange={e => saveDistanceOptions({ ...distanceOptions, enabled: e.target.checked })} />
              Sitting too close
            </label>
            {live && distanceOptions.enabled && (
              <p className="reminder-feedback">{near ? blink.distanceStatus : `Below ${distanceOptions.near} cm for 30s or ${distanceOptions.close} cm for 15s`}</p>
            )}
          </div>
          <SmartBlinkReminder
            enabled={smartEnabled}
            celebrate={celebrate}
            onToggle={enabled => {
              setSmartEnabled(enabled);
              saveSetting(blinkKey, String(enabled));
            }}
            live={live}
            active={isActive}
            desktop={notificationsEnabled}
            calibrating={blink.setup.active}
            stats={stats}
            sampledAt={blink.sampledAt}
            fps={blink.fps}
          />
          {!notificationsEnabled && (smartEnabled || distanceOptions.enabled) && (
            <p className="reminder-feedback">Smart reminders appear inside BlinkSentry only.</p>
          )}
        </section>
      </div>
      <details className="device">
        <summary><Icon name="sliders" size={17}/>Camera &amp; reminder settings<Icon name="next" size={15}/></summary>
        <p className="hint">Closing the window keeps monitoring in the tray. Right-click the tray icon to pause for a meeting. Locking Windows also pauses the camera.</p>
        <div className="device-options">
          <label>
            Camera
            <select
              value={selectedCamera}
              disabled={status === "starting" || paused}
              onChange={(event) => {
                const id = event.target.value;
                setSelectedCamera(id);
                if (error) stop();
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
              saveSetting(recoveryKey, String(e.target.checked));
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
                  saveSetting(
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
                  saveSetting("eyeguard-blink-threshold", null);
                }}
              >
                Reset sensitivity
              </button>
            </div>
          </>
        )}
      </details>
    </section>
  );
}
