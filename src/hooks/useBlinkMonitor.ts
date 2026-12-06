import { useEffect, useRef, useState, type RefObject } from "react";
import { BlinkCounter, eyeGaps, EYE_POINTS } from "../lib/blinkCounter";
import { createLightAdjuster } from "../lib/lowLight";
import { BlinkCalibration } from "../lib/blinkCalibration";

import { BlinkWindow } from "../lib/blinkReminder";

const INITIAL = { windowStats: new BlinkWindow().snapshot(), sampledAt: 0, status: "Camera is off", total: 0, incomplete: false, perMinute: null as number | null, error: "", peak: null as number | null, resolution: "", fps: 0, gap: 0, decision: "" };

export function useBlinkMonitor(
  videoRef: RefObject<HTMLVideoElement | null>,
  canvasRef: RefObject<HTMLCanvasElement | null>,
  active: boolean,
  threshold: number,
  userActive: boolean,
) {
  const [metrics, setMetrics] = useState(INITIAL);
  const calibration = useRef(new BlinkCalibration());
  const counterRef = useRef<BlinkCounter | null>(null);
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
    let frame = 0;
    let detector: import("@mediapipe/tasks-vision").FaceLandmarker | undefined;
    const counter = new BlinkCounter();
    counterRef.current = counter;
    const windowStats = new BlinkWindow();
    const lighting = createLightAdjuster();
    let lastUnreliable = -Infinity;
    let lastFrameTime = -1;
    let lastInference = -Infinity;
    let lastDisplay = -Infinity;
    let startedAt = 0;
    const samples: { time: number; score: number }[] = [];
    let faceStatus = "Waiting for video…";
    const canvas = canvasRef.current;
    const source = videoRef.current;
    const useVideoFrames = typeof source?.requestVideoFrameCallback === "function";
    const processed: number[] = [];
    const intervals: { time: number; gap: number }[] = [];
    function schedule() {
      frame = useVideoFrames && source
        ? source.requestVideoFrameCallback((now, metadata) => processFrame(now, metadata.mediaTime))
        : requestAnimationFrame(now => processFrame(now));
    }
    const watchdog = window.setInterval(() => {
      if (!detector || performance.now() - lastInference < 750) return;
      if (calibration.current.active) {
        calibration.current.cancel("Camera frames stopped. Retry calibration when tracking resumes.");
        syncSetup();
      }
      counter.resetSequence();
      lastUnreliable = performance.now();
      windowStats.update(lastUnreliable, false, false);
      processed.length = samples.length = 0;
      clearOverlay();
      setMetrics(current => ({ ...current, windowStats: windowStats.snapshot(), perMinute: null, fps: 0, peak: null, status: "Waiting for camera frames" }));
    }, 500);
    setMetrics({ ...INITIAL, status: "Loading blink detection…" });

    function clearOverlay() {
      canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    }

    async function initialize() {
      try {
        const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
        const base = `${import.meta.env.BASE_URL}mediapipe`;
        const files = await FilesetResolver.forVisionTasks(`${base}/wasm`);
        if (cancelled) return;
        const model = await FaceLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: `${base}/face_landmarker.task`, delegate: "CPU" },
          runningMode: "VIDEO",
          numFaces: 1,
          outputFaceBlendshapes: true,
          minFaceDetectionConfidence: 0.6,
          minFacePresenceConfidence: 0.6,
          minTrackingConfidence: 0.6,
        });
        if (cancelled) {
          model.close();
          return;
        }
        detector = model;
        startedAt = performance.now();
        schedule();
      } catch (error) {
        if (!cancelled) {
          detector?.close();
          detector = undefined;
          setMetrics({ ...INITIAL, status: "Detection unavailable", error: `Blink detection could not start. Stop and restart the camera to retry. ${error instanceof Error ? error.message : ""}` });
        }
      }
    }

    function processFrame(now: number, mediaTime?: number) {
      if (cancelled || !detector) return;
      // Register before inference so the next frame can queue while we work.
      schedule();
      const video = videoRef.current;
      try {
        if (document.hidden || !video || video.readyState < 2 || video.paused) {
          lastUnreliable = now;
          samples.length = 0;
          counter.resetSequence();
          clearOverlay();
          windowStats.update(now, false, false);
          faceStatus = "Monitoring paused";
        } else if ((mediaTime ?? video.currentTime) !== lastFrameTime) {
          lastInference = now;
          const seconds = mediaTime ?? video.currentTime;
          if (lastFrameTime >= 0) {
            const gap = (seconds - lastFrameTime) * 1000;
            if (gap > 250 || gap <= 0) lastUnreliable = now;
            if (gap <= 0) counter.resetSequence();
            else intervals.push({ time: now, gap });
          }
          lastFrameTime = seconds;
          processed.push(now);
          while (processed.length && processed[0] <= now - 1000) processed.shift();
          const light = lighting.prepare(video, now);
          const result = detector.detectForVideo(light.input, now);
          const face = result.faceLandmarks[0];
          lighting.track(face, now);
          const scores = result.faceBlendshapes[0]?.categories;
          const left = scores?.find((score) => score.categoryName === "eyeBlinkLeft")?.score ?? null;
          const right = scores?.find((score) => score.categoryName === "eyeBlinkRight")?.score ?? null;
          counter.setThreshold(thresholdRef.current);
          const gaps = face ? eyeGaps(face, video.videoWidth, video.videoHeight) : undefined;
          // Measure closure using video timestamps. Keep the rolling minute
          // on the app clock so time away from the camera still expires.
          const usable = !!face && left !== null && right !== null && !light.tooDark;
          const learning = calibration.current.active;
          if (learning) {
            calibration.current.collect(now, usable ? [left, right] : null);
            syncSetup();
          }
          const before = counter.total;
          if (usable && !learning) {
            const [a, b] = calibration.current.adjust(left, right);
            counter.update(a, b, seconds * 1000, gaps, now);
            samples.push({ time: now, score: Math.min(a, b) });
          } else {
            counter.update(null, null, seconds * 1000, undefined, now);
            if (learning) counter.lastDecision = "Calibration blinks excluded";
            lastUnreliable = now;
            samples.length = 0;
          }
          windowStats.update(now, activeRef.current && usable && !learning &&
            processed.length >= 10 && lastUnreliable !== now, counter.total > before);
          faceStatus = light.tooDark
            ? "Too dark to count reliably. Counting paused. Add light in front of you."
            : !usable ? "Eyes not tracked. Face the camera and check the lighting."
            : light.gain > 1.05 ? `Low light · Brightening analysis frames ${light.gain.toFixed(1)}×. Some blinks may be missed.`
            : "Face detected";
          const ctx = canvas?.getContext("2d");
          if (canvas && ctx) {
            if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth;
            if (canvas.height !== video.videoHeight) canvas.height = video.videoHeight;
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
          while (processed.length && processed[0] <= now - 1000) processed.shift();
          while (intervals.length && intervals[0].time <= now - 5000) intervals.shift();
          while (samples.length && samples[0].time < now - 2000) samples.shift();
          setMetrics({
            windowStats: windowStats.snapshot(),
            sampledAt: lastInference,
            fps: processed.length,
            gap: Math.round(Math.max(0, ...intervals.map(sample => sample.gap))),
            decision: counter.lastDecision,
            peak: samples.length ? Math.max(...samples.map(sample => sample.score)) : null,
            resolution: video?.videoWidth ? `${video.videoWidth} × ${video.videoHeight}` : "",
            status: faceStatus,
            total: counter.total,
            incomplete: now - lastUnreliable < 60_000,
            perMinute: now - startedAt >= 60_000 && now - lastUnreliable >= 1000 ? recent : null,
            error: "",
          });
        }
      } catch {
        calibration.current.cancel();
        syncSetup();
        detector.close();
        detector = undefined;
        clearOverlay();
        setMetrics((current) => ({ ...current, status: "Detection stopped", error: "Blink detection failed. Stop and restart the camera to retry." }));
      }
    }
    void initialize();
    return () => {
      cancelled = true;
      counterRef.current = null;
      window.clearInterval(watchdog);
      if (useVideoFrames && source) source.cancelVideoFrameCallback(frame);
      else cancelAnimationFrame(frame);
      detector?.close();
      clearOverlay();
    };
  }, [active, videoRef, canvasRef]);

  return { ...metrics, setup, configure, readTotal: () => counterRef.current?.total ?? 0 };
}
