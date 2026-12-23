package com.eyeguard.mobile

import kotlin.math.abs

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
        detector.reset()
        wasTracking = false
        reliable = false
    }

    private var previous: Long? = null
    private val detector = BlinkDetector()
    private var total = 0
    private var tracked = 0L
    internal val trackedMs: Long get() = tracked
    private var continuous = 0L
    private val events = ArrayDeque<Long>()
    private var reliable = false

    // Preserve session totals and the accepted profile, never bridge a lock
    // with a pending blink, calibration exercise or pre-lock reminder window.
    internal fun pause() {
        if (calibrating) calibration.command(CalibrationCommand.CANCEL)
        previous = null
        wasTracking = false
        reliable = false
        detector.reset(clearCooldown = true)
        continuous = 0
        events.clear()
    }

    fun update(t: Long, eyes: Eyes?, pitch: Float? = null): Reading {
        if (calibrating) {
            calibration.collect(t, eyes)
            // Even the final practice frame is excluded. The next real observation
            // must establish a fresh baseline before any blink can be counted.
            return Reading(total, tracked / 1000, tracking = eyes != null, calibration = calibration.state)
        }
        val delta = previous?.let { t - it }
        if (delta == null || delta !in 1..250 || eyes == null)
            detector.reset(clearCooldown = delta != null && delta <= 0)
        if (delta != null && (delta > 5000 || delta <= 0)) {
            continuous = 0
            events.clear()
        }
        reliable = eyes != null && delta != null && delta in 1..250 && wasTracking
        if (eyes != null) {
            if (reliable && delta != null) {
                tracked += delta
                continuous += delta
            }
            previous = t
            if (detector.update(t, eyes, pitch, calibration.profile)) {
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
