package com.eyeguard.mobile

import android.content.Context
import android.os.SystemClock
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarker
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarkerResult
import java.io.Closeable
import java.time.ZoneId

// CameraX invokes analyze and the service queues close on the same worker.
internal class EyeAnalyzer(
    private val context: Context,
    private val session: BlinkSession,
    private val daily: DailyAccumulator,
    private val report: (Reading, BlinkSample, Proximity, Lighting) -> Unit,
    private val failure: () -> Unit,
) : ImageAnalysis.Analyzer, Closeable {
    private var model: FaceLandmarker? = null
    private val distance = ViewingDistance()
    private val proximity = ProximityTimer()
    @Volatile var reminderOptions = ReminderOptions()
    @Volatile internal var lens: CameraLens? = null
    @Volatile internal var previewVisible = false
    @Volatile internal var thermalLimited = false
    private val adaptive = !BuildConfig.DEBUG || PerformanceTest.adaptive.value
    private val pacer = FramePacer(adaptive)
    private val frames = UprightFrame()
    private val light = LowLightFrame()
    private var stats: SessionStats? = null
    private var lastTracking = false
    private var lastReport = -1L
    private var wasNear = false
    private var closed = false

    // Commands run on the same executor as analyze(), including during camera rebinds.
    fun calibrate(command: CalibrationCommand) {
        if (closed || (command == CalibrationCommand.CANCEL && !session.calibrating)) return
        session.calibrate(command)
        lastReport = -1L
    }

    private fun createModel(): FaceLandmarker {
        val options = FaceLandmarker.FaceLandmarkerOptions.builder()
            .setBaseOptions(BaseOptions.builder().setModelAssetPath("face_landmarker.task").build())
            .setRunningMode(RunningMode.VIDEO)
            .setNumFaces(1)
            .setMinFaceDetectionConfidence(.6f)
            .setMinFacePresenceConfidence(.6f)
            .setMinTrackingConfidence(.6f)
            .setOutputFaceBlendshapes(true)
            .setOutputFacialTransformationMatrixes(true)
            .build()
        return FaceLandmarker.createFromOptions(context, options)
    }

    override fun analyze(image: ImageProxy) {
        try {
            if (closed) return
            val t = image.imageInfo.timestamp / 1_000_000
            // Skip before bitmap conversion. The finally block still releases CameraX's buffer.
            val minimumInterval = if (thermalLimited) THERMAL_MIN_INTERVAL_MS else 0L
            if (!pacer.accept(t, minimumInterval, background = !previewVisible)) return
            if (BuildConfig.DEBUG && stats == null) stats = SessionStats(context, adaptive)
            val detector = model ?: createModel().also { model = it }
            val upright = light.prepare(frames.convert(image), t, image.imageInfo.rotationDegrees)
            val frame = BitmapImageBuilder(upright).build()
            val width = upright.width
            val height = upright.height
            val result = try {
                val start = if (BuildConfig.DEBUG) SystemClock.elapsedRealtimeNanos() else 0L
                detector.detectForVideo(frame, t).also {
                    stats?.record(SystemClock.elapsedRealtimeNanos() - start)
                }
            } finally {
                frame.close()
            }
            val face = result.faceLandmarks().firstOrNull().orEmpty()
            if (face.size > 263) {
                light.track(t, face[33].x(), face[33].y(), face[263].x(), face[263].y())
            }
            // Keep looking for the face to reacquire the eyes, but treat darkness
            // as a tracking gap for calibration, blink counts, distance and alerts.
            val eyes = if (light.lighting == Lighting.TOO_DARK) null else read(result, width, height)
            pacer.observedFace(face.isNotEmpty())
            val pose = result.facialTransformationMatrixes().orElse(null)?.firstOrNull()
            val estimate = distance.update(
                t, eyes, lens?.focalPixels(image.width, image.height), pose,
                width, height, face.size,
            ) { i -> Point(face[i].x() * width, face[i].y() * height) }
            if (session.calibrating && !previewVisible) calibrate(CalibrationCommand.CANCEL)
            val practice = session.calibrating
            val reading = session.update(t, eyes, headPitch(pose))
            val options = reminderOptions
            val measured = if (practice) null else distance.freshCm
            daily.record(session.trackedMs, reading.total, measured, options.limitCm,
                System.currentTimeMillis(), ZoneId.systemDefault())
            daily.drain(force = practice || !reading.tracking)?.let { StatsStore.record(context, it) }
            val limit = options.limitCm.takeIf { options.distance && !practice }
            val near = proximity.update(t, measured, limit)
            val reportInterval = if (previewVisible) 150L else 500L
            if (lastReport < 0 || practice != session.calibrating || (near && !wasNear) ||
                reading.tracking != lastTracking || t - lastReport >= reportInterval) {
                report(reading.copy(distance = estimate), session.reminderSample(),
                    proximity.snapshot(), light.lighting)
                lastReport = t
                lastTracking = reading.tracking
            }
            wasNear = near
        } catch (e: Exception) {
            android.util.Log.e("EyeGuard", "Could not analyse a camera frame", e)
            closed = true
            failure()
        } finally {
            image.close()
        }
    }

    private fun read(result: FaceLandmarkerResult, width: Int, height: Int): Eyes? {
        val face = result.faceLandmarks().firstOrNull() ?: return null
        val scores = result.faceBlendshapes().orElse(null)?.firstOrNull() ?: return null
        if (face.size <= 387) return null
        fun point(i: Int) = Point(face[i].x() * width, face[i].y() * height)
        fun score(name: String) = scores.firstOrNull { it.categoryName() == name }
            ?.score()?.takeIf { it in 0f..1f }
        return Eyes(
            score("eyeBlinkLeft") ?: return null, score("eyeBlinkRight") ?: return null,
            eyeRatio(point(362), point(385), point(387), point(263), point(373), point(380)) ?: return null,
            eyeRatio(point(33), point(160), point(158), point(133), point(153), point(144)) ?: return null,
        )
    }

    override fun close() {
        closed = true
        session.pause()
        StatsStore.record(context, daily.drain(force = true), finish = true)
        frames.close()
        light.close()
        model?.close()
        model = null
        stats?.finish(pacer.skipped)
    }
}
