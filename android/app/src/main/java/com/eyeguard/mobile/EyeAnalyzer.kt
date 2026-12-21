package com.eyeguard.mobile

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Matrix
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarker
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarkerResult
import java.io.Closeable

// CameraX invokes analyze and the service queues close on the same worker.
class EyeAnalyzer(
    private val context: Context,
    private val report: (Reading, Boolean) -> Unit,
    private val failure: () -> Unit,
) : ImageAnalysis.Analyzer, Closeable {
    private var model: FaceLandmarker? = null
    private val session = BlinkSession()
    private var lastTime = -1L
    private var lastReport = -1L
    private var closed = false

    private fun createModel(): FaceLandmarker {
        val options = FaceLandmarker.FaceLandmarkerOptions.builder()
            .setBaseOptions(BaseOptions.builder().setModelAssetPath("face_landmarker.task").build())
            .setRunningMode(RunningMode.VIDEO)
            .setNumFaces(1)
            .setMinFaceDetectionConfidence(.6f)
            .setMinFacePresenceConfidence(.6f)
            .setMinTrackingConfidence(.6f)
            .setOutputFaceBlendshapes(true)
            .build()
        return FaceLandmarker.createFromOptions(context, options)
    }

    override fun analyze(image: ImageProxy) {
        try {
            if (closed) return
            val t = image.imageInfo.timestamp / 1_000_000
            if (t <= lastTime) return
            lastTime = t
            val detector = model ?: createModel().also { model = it }
            val bitmap = image.toBitmap()
            val rotation = image.imageInfo.rotationDegrees
            val upright = if (rotation == 0) bitmap else {
                val transform = Matrix().apply { postRotate(rotation.toFloat()) }
                Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, transform, false)
                    .also { if (it !== bitmap) bitmap.recycle() }
            }
            val frame = BitmapImageBuilder(upright).build()
            val eyes = try {
                read(detector.detectForVideo(frame, t), upright.width, upright.height)
            } finally {
                frame.close()
            }
            val reading = session.update(t, eyes)
            val remind = session.reminderDue()
            if (remind || lastReport < 0 || t - lastReport >= 150) {
                report(reading, remind)
                lastReport = t
            }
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
        model?.close()
        model = null
    }
}
