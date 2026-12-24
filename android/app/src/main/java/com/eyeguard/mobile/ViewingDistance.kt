package com.eyeguard.mobile

import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

// The camera delivers a centre crop at the stream aspect ratio. Use the raw
// buffer dimensions before the bitmap is rotated for the face detector.
internal data class CameraLens(
    val focalMm: Float,
    val widthMm: Float, val heightMm: Float,
    val pixelWidth: Int, val pixelHeight: Int,
    val activeWidth: Int, val activeHeight: Int,
) {
    fun focalPixels(width: Int, height: Int): Float? {
        if (width <= 0 || height <= 0 || activeWidth !in 1..pixelWidth ||
            activeHeight !in 1..pixelHeight || widthMm <= 0 || heightMm <= 0) return null
        val fx = focalMm * pixelWidth / widthMm
        val fy = focalMm * pixelHeight / heightMm
        if (min(fx, fy) <= 0f || max(fx, fy) > min(fx, fy) * 1.1f) return null
        val scale = max(width.toFloat() / activeWidth, height.toFloat() / activeHeight)
        val focal = (fx + fy) * .5f * scale
        return focal.takeIf { it.isFinite() && it / max(width, height) in .25f..3f }
    }
}

sealed interface Distance {
    data object Waiting : Distance
    data object Unsupported : Distance
    data object Align : Distance
    data object Measuring : Distance
    data class Estimate(val cm: Int) : Distance
}

// Only scalar measurements are kept. The initial iris width establishes a
// personal eye-corner span in cm, so a change in gaze alone won't move the gauge.
internal class ViewingDistance {
    private data class Sample(val time: Long, val value: Float)
    private val reference = ArrayDeque<Sample>()
    private val recent = ArrayDeque<Sample>()
    private var spanCm: Float? = null
    private var lastValid: Long? = null
    private var displayed: Distance.Estimate? = null
    // The gauge can hold its number through a blink. Alerts require fresh measurements.
    var freshCm: Float? = null
        private set

    private fun reset() {
        reference.clear()
        spanCm = null
        lastValid = null
        recent.clear()
        displayed = null
    }

    private fun unavailable(reason: Distance): Distance {
        recent.clear()
        displayed = null
        return reason
    }

    private fun median(values: ArrayDeque<Sample>) = values.map { it.value }.sorted()[values.size / 2]

    fun update(
        time: Long, eyes: Eyes?, focalPx: Float?, pose: FloatArray?,
        width: Int, height: Int, landmarkCount: Int, point: (Int) -> Point,
    ): Distance {
        freshCm = null
        val age = lastValid?.let { time - it }
        if (age != null && age !in 1..1000) reset()
        if (focalPx == null || !focalPx.isFinite() || focalPx <= 0f)
            return unavailable(Distance.Unsupported)
        if (eyes == null) return unavailable(Distance.Waiting)
        if (landmarkCount < 478 || pose == null || pose.size != 16)
            return unavailable(Distance.Align)

        // MediaPipe's column-major transformation gives the horizontal and
        // forward face axes. Reject large turns and compensate for mild yaw.
        val horizontal = hypot(pose[0], pose[1])
        val projection = horizontal / hypot(horizontal, pose[2])
        val forward = hypot(hypot(pose[8], pose[9]), pose[10])
        if (projection !in .92f..1f || abs(pose[10]) / forward !in .7f..1f)
            return unavailable(Distance.Align)

        if (max(eyes.left, eyes.right) > .35f || min(eyes.leftGap, eyes.rightGap) < .065f) {
            if (age != null && age in 1..400) return displayed ?: Distance.Measuring
            return unavailable(Distance.Measuring)
        }

        fun span(a: Int, b: Int): Float {
            val p = point(a)
            val q = point(b)
            fun visible(v: Point) = v.x in width * .01f..width * .99f &&
                v.y in height * .01f..height * .99f
            if (!visible(p) || !visible(q)) return 0f
            return hypot(p.x - q.x, p.y - q.y)
        }

        val right = span(469, 471)
        val left = span(474, 476)
        val corners = span(33, 263) / projection
        if (min(left, right) < 6f || max(left, right) > 1.3f * min(left, right) || corners < 20f)
            return unavailable(Distance.Align)

        if (spanCm == null) {
            // Pinhole model using the same assumed 11.7 mm iris as desktop.
            val iris = (left + right) * .5f
            val observedSpan = 1.17f * corners / iris
            if (observedSpan !in 5f..14f) return unavailable(Distance.Align)
            while (reference.isNotEmpty() && time - reference.first().time > 1500) reference.removeFirst()
            reference.addLast(Sample(time, observedSpan))
            lastValid = time
            if (reference.size < 5 || time - reference.first().time < 500) return Distance.Measuring
            spanCm = median(reference)
            reference.clear()
        }

        val cm = focalPx * checkNotNull(spanCm) / corners
        if (cm !in 5f..150f) return unavailable(Distance.Align)
        lastValid = time
        // Keep two previous samples at slower frame rates, never older than 750 ms.
        while (recent.isNotEmpty() && time - recent.first().time > (if (recent.size > 2) 500L else 750L))
            recent.removeFirst()
        recent.addLast(Sample(time, cm))
        if (recent.size < 3 || time - recent.first().time < 150) return Distance.Measuring
        val smooth = median(recent)
        freshCm = smooth
        val old = displayed
        if (old != null && abs(smooth - old.cm) < 1.25f) return old
        return Distance.Estimate(smooth.roundToInt()).also { displayed = it }
    }
}
