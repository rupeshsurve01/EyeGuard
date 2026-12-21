import { DEFAULT_HORIZONTAL_FOV, DistanceChecks, DistanceSmoother, estimateDistance, type DistanceReading } from "../lib/viewingDistance";
import { DistanceSession, historyStore } from "../lib/blinkHistory";
import { DistanceTimer, distanceMessage, lastKey, type DistanceOptions } from "../lib/distanceReminder";
import { notify } from "../lib/notify";
import { FaceSearch, watchCamera } from "../lib/watchCamera";
import { useEffect, useRef, useState, type RefObject } from "react";
import { BlinkCounter, EYE_POINTS } from "../lib/blinkCounter";
import { loadBlinkModel, readEyes } from "../lib/blinkVision";
import { createLightAdjuster } from "../lib/lowLight";
import { BlinkCalibration } from "../lib/blinkCalibration";

import { BlinkWindow } from "../lib/blinkReminder";

const NO_DISTANCE: DistanceReading = { cm: null, message: "Start the camera to estimate distance" };
const INITIAL = { distanceChecks: [] as string[], distance: NO_DISTANCE, windowStats: new BlinkWindow().snapshot(), sampledAt: 0, status: "Camera is off", total: 0, incomplete: false, perMinute: null as number | null, error: "", peak: null as number | null, resolution: "", fps: 0, gap: 0, decision: "", inferenceMs: 0, searching: false };

export function useBlinkMonitor(
  videoRef: RefObject<HTMLVideoElement | null>,
  canvasRef: RefObject<HTMLCanvasElement | null>,
  active: boolean,
  threshold: number,
  userActive: boolean,
  distanceFov = DEFAULT_HORIZONTAL_FOV,
  options: DistanceOptions,
  desktop: boolean,
  reportFace: (at: number | null) => void,
  denoise = false,
) {
  const preferences = useRef({ options, desktop });
  preferences.current = { options, desktop };
  const lastAlert = useRef(0);
  const fovRef = useRef(distanceFov);
  fovRef.current = distanceFov;
  const [metrics, setMetrics] = useState(INITIAL);
  const [distanceStatus, setDistanceStatus] = useState("");
  const calibration = useRef(new BlinkCalibration());
  const counterRef = useRef<BlinkCounter | null>(null);
  const denoiseRef = useRef(denoise);
  useEffect(() => {
    if (denoiseRef.current === denoise) return;
    denoiseRef.current = denoise;
    // Don't combine a closure from one mode with a reopening from another.
    counterRef.current?.resetSequence();
  }, [denoise]);
  const [setup, setSetup] = useState({ active: false, calibrated: false, message: "" });
  function syncSetup() {
    const { active, calibrated, message } = calibration.current;
    setSetup(old => old.active === active && old.calibrated === calibrated && old.message === message
      ? old : { active, calibrated, message });
  }
  function configure(action: "start" | "cancel" | "reset") {
    if (action === "start") calibration.current.start(performance.now());
    else if (action === "cancel") calibration.current.cancel();
    else calibration.current.reset();
    counterRef.current?.resetSequence();
    syncSetup();
  }
  const activeRef = useRef(userActive);
  useEffect(() => { activeRef.current = userActive; }, [userActive]);
  const thresholdRef = useRef(threshold);
  useEffect(() => { thresholdRef.current = threshold; }, [threshold]);

  useEffect(() => {
    calibration.current.reset();
    syncSetup();
    if (!active) {
      setMetrics(INITIAL);
      return;
    }
    let cancelled = false;
    let stopFrames: (() => void) | undefined;
    let detector: import("@mediapipe/tasks-vision").FaceLandmarker | undefined;
    const counter = new BlinkCounter();
    counterRef.current = counter;
    const windowStats = new BlinkWindow();
    const lighting = createLightAdjuster();
    const search = new FaceSearch();
    const distanceFilter = new DistanceSmoother();
    const distanceSession = new DistanceSession();
    const timer = new DistanceTimer();
    let sending = false;
    setDistanceStatus("Waiting for camera frames.");
    try {
      lastAlert.current = Number(localStorage.getItem(lastKey)) || lastAlert.current;
    } catch { /* Keep the in-memory cooldown. */ }
    const distanceChecks = new DistanceChecks();
    let distanceIssues: string[] = [];
    let distance = NO_DISTANCE;
    let previousFov = fovRef.current;
    let previousSize = "";
    function clearDistance(message = "Waiting for camera frames") {
      search.reset();
      distanceSession.reset();
      timer.reset();
      setDistanceStatus(message);
      distanceFilter.reset();
      distanceChecks.reset();
      distanceIssues = [message];
      distance = { cm: null, message };
    }
    let lastUnreliable = -Infinity;
    let lastFrameTime = -1;
    let lastInference = -Infinity;
    let lastDisplay = -Infinity;
    let startedAt = 0;
    const samples: { time: number; score: number }[] = [];
    let faceStatus = "Waiting for video…";
    const canvas = canvasRef.current;
    const source = videoRef.current;
    const processed: { time: number; cost: number }[] = [];
    const intervals: { time: number; gap: number }[] = [];
    const watchdog = window.setInterval(() => {
      if (!detector || performance.now() - lastInference < 750) return;
      reportFace(null);
      if (calibration.current.active) {
        calibration.current.cancel("Camera frames stopped. Retry calibration when tracking resumes.");
        syncSetup();
      }
      counter.resetSequence();
      clearDistance();
      lastUnreliable = performance.now();
      windowStats.update(lastUnreliable, false, false);
      processed.length = samples.length = intervals.length = 0;
      clearOverlay();
      setMetrics(current => ({ ...current, distanceChecks: distanceIssues, distance, windowStats: windowStats.snapshot(), perMinute: null, fps: 0, peak: null, status: "Waiting for camera frames" }));
    }, 500);
    setMetrics({ ...INITIAL, status: "Loading blink detection…" });

    function clearOverlay() {
      canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    }

    async function initialize() {
      try {
        const model = await loadBlinkModel(import.meta.env.BASE_URL, () => cancelled);
        if (!model) return;
        if (cancelled) {
          model.close();
          return;
        }
        detector = model;
        startedAt = performance.now();
        if (!source) throw new Error("Camera unavailable");
        stopFrames = watchCamera(source,
          (image, seconds) => processFrame(performance.now(), image, seconds),
          () => search.shouldProcess(performance.now(), calibration.current.active));
      } catch (error) {
        if (!cancelled) {
          detector?.close();
          detector = undefined;
          setMetrics({ ...INITIAL, status: "Detection unavailable", error: `Blink detection could not start. Stop and restart the camera to retry. ${error instanceof Error ? error.message : ""}` });
        }
      }
    }

    function processFrame(now: number, video: HTMLVideoElement | HTMLCanvasElement, seconds: number) {
      if (cancelled || !detector) return;
      const width = "videoWidth" in video ? video.videoWidth : video.width;
      const height = "videoHeight" in video ? video.videoHeight : video.height;
      try {
        if (!width || !height) {
          clearDistance();
          lastUnreliable = now;
          samples.length = 0;
          counter.resetSequence();
          clearOverlay();
          windowStats.update(now, false, false);
          faceStatus = "Monitoring paused";
        } else if (seconds !== lastFrameTime) {
          lastInference = now;
          if (lastFrameTime >= 0) {
            const gap = (seconds - lastFrameTime) * 1000;
            if (gap > 250 || gap <= 0) lastUnreliable = now;
            if (gap <= 0) counter.resetSequence();
            else intervals.push({ time: now, gap });
          }
          lastFrameTime = seconds;
          const light = lighting.prepare(video, now, denoiseRef.current);
          const start = performance.now();
          const result = detector.detectForVideo(light.input, now);
          processed.push({ time: now, cost: performance.now() - start });
          while (processed.length && processed[0].time <= now - 1000) processed.shift();
          const { face, left, right, gaps, pitch, usable } = readEyes(result, width, height, light.tooDark);
          lighting.track(face, now);
          counter.setThreshold(thresholdRef.current);
          // Measure closure using video timestamps. Keep the rolling minute
          // on the app clock so time away from the camera still expires.
          const frameSize = `${width}x${height}`;
          if (previousFov !== fovRef.current || previousSize !== frameSize) clearDistance();
          search.observe(now, !!face);
          previousFov = fovRef.current;
          previousSize = frameSize;
          const rawDistance = estimateDistance({
            face, matrix: result.facialTransformationMatrixes[0]?.data,
            width, height, left, right, usable, tooDark: light.tooDark, fov: fovRef.current,
          });
          distanceIssues = distanceChecks.update(rawDistance, now);
          distance = distanceFilter.update(rawDistance, now);
          const learning = calibration.current.active;
          const prefs = preferences.current;
          const wallTime = Date.now();
          // Report independently of userActive so a face can wake an idle session.
          if (face && !light.tooDark) reportFace(wallTime);
          distanceSession.sample(now, new Date(wallTime), distance.estimateCm,
            activeRef.current && usable && !learning);
          if (learning || !activeRef.current) timer.reset();
          else if (timer.update(distance.estimateCm, prefs.options, now, wallTime, lastAlert.current) && !sending) {
            sending = true;
            void notify(distanceMessage, () => !cancelled && activeRef.current && !calibration.current.active &&
              preferences.current.options === prefs.options && performance.now() - lastInference < 750 &&
              (distance.estimateCm ?? Infinity) < prefs.options.near, prefs.desktop, () => {
                lastAlert.current = Date.now();
                try {
                  localStorage.setItem(lastKey, String(lastAlert.current));
                } catch { /* Keep the in-memory cooldown. */ }
              }).finally(() => { sending = false; });
          }
          if (prefs.options.enabled) setDistanceStatus(learning ? "Paused during calibration."
            : !activeRef.current ? "Paused while idle."
            : timer.status(wallTime, lastAlert.current));
          if (learning) {
            calibration.current.collect(now, usable ? [left, right] : null, pitch);
            syncSetup();
          }
          const before = counter.total;
          if (usable && !learning) {
            const wasCalibrated = calibration.current.applyingProfile;
            const [a, b] = calibration.current.adjust(left, right, pitch);
            // Never combine a closure and a reopening on different score scales.
            if (wasCalibrated !== calibration.current.applyingProfile) counter.resetSequence();
            counter.update(a, b, seconds * 1000, gaps, now, pitch);
            samples.push({ time: now, score: Math.min(a, b) });
          } else {
            counter.update(null, null, seconds * 1000, undefined, now);
            if (learning) counter.lastDecision = "Calibration blinks excluded";
            lastUnreliable = now;
            samples.length = 0;
          }
          const trackedMs = windowStats.update(now, activeRef.current && usable && !learning &&
            processed.length >= 10 && lastUnreliable !== now, counter.total > before);
          if (trackedMs) historyStore.record(new Date(), trackedMs, counter.total > before);
          faceStatus = light.tooDark
            ? "Too dark to count reliably. Counting paused. Add light in front of you."
            : !usable ? "Eyes not tracked. Face the camera and check the lighting."
              : light.correction === "denoised" ? "Low light · Enhancing shadows and reducing noise for tracking."
              : light.correction === "gamma" ? "Low light · Enhancing shadows for tracking. Some blinks may be missed."
              : light.correction === "brightness" ? "Low light · Brightening frames for tracking. Some blinks may be missed."
                : "Face detected";
          const ctx = !document.hidden && canvas?.getClientRects().length ? canvas.getContext("2d") : null;
          if (canvas && ctx) {
            if (canvas.width !== width) canvas.width = width;
            if (canvas.height !== height) canvas.height = height;
            clearOverlay();
            ctx.fillStyle = "#34d399";
            if (face) EYE_POINTS.forEach((index) => {
              const point = face[index];
              ctx.beginPath();
              ctx.arc(point.x * canvas.width, point.y * canvas.height, 2.5, 0, Math.PI * 2);
              ctx.fill();
            });
          }
        } else if (now - lastInference > 500) {
          clearDistance();
          lastUnreliable = now;
          samples.length = 0;
          counter.resetSequence();
          clearOverlay();
          windowStats.update(now, false, false);
          faceStatus = "Waiting for new video frames…";
        }
        if (now - lastDisplay >= 200) {
          lastDisplay = now;
          const recent = counter.lastMinute(now);
          while (processed.length && processed[0].time <= now - 1000) processed.shift();
          while (intervals.length && intervals[0].time <= now - 5000) intervals.shift();
          while (samples.length && samples[0].time < now - 2000) samples.shift();
          setMetrics({
            distanceChecks: distanceIssues,
            distance,
            windowStats: windowStats.snapshot(),
            sampledAt: lastInference,
            fps: processed.length,
            inferenceMs: processed.reduce((sum, item) => sum + item.cost, 0) / Math.max(1, processed.length),
            searching: search.searching(now) && !calibration.current.active,
            gap: Math.round(Math.max(0, ...intervals.map(sample => sample.gap))),
            decision: counter.lastDecision,
            peak: samples.length ? Math.max(...samples.map(sample => sample.score)) : null,
            resolution: width ? `${width} × ${height}` : "",
            status: faceStatus,
            total: counter.total,
            incomplete: now - lastUnreliable < 60_000,
            perMinute: now - startedAt >= 60_000 && now - lastUnreliable >= 1000 ? recent : null,
            error: "",
          });
        }
      } catch {
        reportFace(null);
        calibration.current.cancel();
        syncSetup();
        stopFrames?.();
        lighting.dispose();
        detector.close();
        detector = undefined;
        clearOverlay();
        setMetrics((current) => ({ ...current, distanceChecks: ["Detection stopped. Restart the camera."], distance: NO_DISTANCE, status: "Detection stopped", error: "Blink detection failed. Stop and restart the camera to retry." }));
      }
    }
    const save = () => historyStore.flush();
    window.addEventListener("pagehide", save);
    void initialize();
    return () => {
      reportFace(null);
      window.removeEventListener("pagehide", save);
      save();
      cancelled = true;
      counterRef.current = null;
      window.clearInterval(watchdog);
      stopFrames?.();
      lighting.dispose();
      detector?.close();
      clearOverlay();
    };
  }, [active, videoRef, canvasRef, reportFace]);

  return { ...metrics, distanceStatus, setup, configure, readTotal: () => counterRef.current?.total ?? 0 };
}
