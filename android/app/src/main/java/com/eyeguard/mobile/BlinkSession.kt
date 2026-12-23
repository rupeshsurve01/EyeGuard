package com.eyeguard.mobile

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

data class Point(val x: Float, val y: Float)

// Pixel coordinates. Project lid separation onto the normal to the eye corners.
fun eyeRatio(a: Point, b: Point, c: Point, d: Point, e: Point, f: Point): Float? {
    val x = d.x - a.x
    val y = d.y - a.y
    val span = x*x + y*y
    if (span < 64f) return null
    fun across(p: Point, q: Point) = abs(x * (p.y - q.y) - y * (p.x - q.x))
    return ((across(b, f) + across(c, e)) / (2 * span)).takeIf { it.isFinite() }
}

data class Eyes(val left: Float, val right: Float, val leftGap: Float, val rightGap: Float)

data class Reading(
    val total: Int = 0,
    val seconds: Long = 0,
    val perMinute: Int? = null,
    val tracking: Boolean = false,
    val distance: Distance = Distance.Waiting,
    val calibration: CalibrationState = CalibrationState(),
    val minuteWaitSeconds: Int = 60,
)

class BlinkSession {
    private val calibration = BlinkCalibration()
    internal val calibrating get() = calibration.state.active

    internal fun calibrate(command: CalibrationCommand) {
        calibration.command(command)
        resetEyes()
        wasTracking = false
        reliable = false
    }

    private var previous: Long? = null
    private var closedAt: Long? = null
    private var lastBlink: Long? = null
    private var baseline: Eyes? = null
    private var strong = false
    private var total = 0
    private var tracked = 0L
    internal val trackedMs: Long get() = tracked
    private var continuous = 0L
    private val events = ArrayDeque<Long>()
    private var reliable = false

    private fun resetEyes() {
        baseline = null
        closedAt = null
    }

    // A count requires open -> bilateral closure -> reopening. Freeze the
    // reference through the closure so a held squint can't become "open".
    private fun blink(t: Long, eyes: Eyes): Boolean {
        val ref = baseline
        val profile = calibration.profile
        if (ref == null) {
            if ((max(eyes.left, eyes.right) < .30f && min(eyes.leftGap, eyes.rightGap) >= .065f) ||
                profile?.atRest(eyes) == true)
                baseline = eyes
            return false
        }
        val leftRatio = eyes.leftGap / ref.leftGap
        val rightRatio = eyes.rightGap / ref.rightGap
        val narrower = max(leftRatio, rightRatio)
        val score = min(eyes.left, eyes.right)
        val rise = min(eyes.left - ref.left, eyes.right - ref.right)
        val supported = narrower < .54f && score >= .22f && rise >= .10f
        val quickDip = (narrower < .76f && rise >= .14f) || profile?.supports(ref, eyes) == true
        // A naturally elevated resting score must not turn a tiny fluctuation
        // across the absolute score cutoff into a blink.
        val scoreClosure = score >= .55f &&
            (profile == null || max(ref.left, ref.right) < .30f || rise >= .20f)
        val open = min(leftRatio, rightRatio) >= .80f &&
            (max(eyes.left, eyes.right) < .35f || profile?.atRest(eyes) == true)
        val start = closedAt
        if (start == null && (scoreClosure || supported || quickDip)) {
            closedAt = t
            strong = score >= .75f || supported || quickDip
            return false
        }
        if (start != null) {
            val duration = t - start
            if (duration > 650) {
                resetEyes()
                return false
            }
            if (!open) return false
            closedAt = null
            if (duration < (if (strong) 12 else 25) || lastBlink?.let { t - it < 200 } == true)
                return false
            lastBlink = t
            return true
        }
        if (open) {
            fun smooth(a: Float, b: Float) = a * .9f + b * .1f
            baseline = Eyes(smooth(ref.left, eyes.left), smooth(ref.right, eyes.right),
                smooth(ref.leftGap, eyes.leftGap), smooth(ref.rightGap, eyes.rightGap))
        }
        return false
    }

    fun update(t: Long, eyes: Eyes?): Reading {
        if (calibrating) {
            calibration.collect(t, eyes)
            // Even the final practice frame is excluded. The next real observation
            // must establish a fresh baseline before any blink can be counted.
            return Reading(total, tracked / 1000, tracking = eyes != null, calibration = calibration.state)
        }
        val delta = previous?.let { t - it }
        if (delta == null || delta !in 1..250 || eyes == null) resetEyes()
        if (delta != null && (delta > 5000 || delta <= 0)) {
            continuous = 0
            events.clear()
            lastBlink = null
        }
        reliable = eyes != null && delta != null && delta in 1..250 && wasTracking
        if (eyes != null) {
            if (reliable && delta != null) {
                tracked += delta
                continuous += delta
            }
            previous = t
            if (blink(t, eyes)) {
                total++
                events.addLast(continuous)
            }
        }
        wasTracking = eyes != null
        while (events.isNotEmpty() && events.first() <= continuous - 300_000) events.removeFirst()
        val rate = if (wasTracking && continuous >= 60_000)
            events.count { it > continuous - 60_000 } else null
        return Reading(total, tracked / 1000, rate, wasTracking, calibration = calibration.state,
            minuteWaitSeconds = (60L - continuous / 1000).coerceAtLeast(0).toInt())
    }

    private var wasTracking = false

    internal fun reminderSample() = BlinkSample(
        continuous, reliable, events.size, events.count { it > continuous - 120_000 },
    )
}
