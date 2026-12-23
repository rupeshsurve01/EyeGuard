package com.eyeguard.mobile

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

internal enum class CalibrationCommand { START, CANCEL, RESET }

enum class CalibrationIssue { TRACKING, SLOW_FRAMES, REST, NOISE, BLINKS, INTERRUPTED }

data class CalibrationState(
    val secondsLeft: Int = 0,
    val calibrated: Boolean = false,
    val clearBlinks: Int = 0,
    val usableSeconds: Int = 0,
    val extraTime: Boolean = false,
    val issue: CalibrationIssue? = null,
) {
    val active get() = secondsLeft > 0
    val failed get() = !active && issue != null
}

internal data class BlinkProfile(val rest: Eyes, val leftRise: Float, val rightRise: Float) {
    fun atRest(eyes: Eyes): Boolean =
        eyes.left <= rest.left + .06f && eyes.right <= rest.right + .06f &&
            eyes.leftGap >= rest.leftGap * .80f && eyes.rightGap >= rest.rightGap * .80f

    // Only extend the detector when the current open-eye reference resembles the
    // calibration pose. A score change alone is insufficient for a weak blink.
    fun supports(ref: Eyes, eyes: Eyes): Boolean =
        atRest(ref) && ref.leftGap <= rest.leftGap * 1.3f && ref.rightGap <= rest.rightGap * 1.3f &&
            eyes.left - ref.left >= leftRise && eyes.right - ref.right >= rightRise &&
            eyes.leftGap < ref.leftGap * .76f && eyes.rightGap < ref.rightGap * .76f
}

// Session-local. Keep only the eye scores and ratios for the duration of the exercise.
internal class BlinkCalibration {
    private data class Sample(val connected: Boolean, val time: Long, val eyes: Eyes)
    private data class Fit(val count: Int = 0, val issue: CalibrationIssue? = null,
        val result: BlinkProfile? = null)
    private val samples = mutableListOf<Sample>()
    private var start: Long? = null
    private var previous: Long? = null
    private var usableMs = 0L
    private var slowMs = 0L
    private var nextCheck = 0L
    var profile: BlinkProfile? = null
        private set
    var state = CalibrationState()
        private set

    fun command(command: CalibrationCommand) {
        samples.clear()
        previous = null
        start = null
        usableMs = 0
        slowMs = 0
        nextCheck = 0
        if (command == CalibrationCommand.RESET) profile = null
        state = CalibrationState(if (command == CalibrationCommand.START) 12 else 0, profile != null)
    }

    fun collect(t: Long, eyes: Eyes?) {
        if (!state.active) return
        if (start == null) start = t
        val elapsed = t - checkNotNull(start)
        if (eyes != null && eyes.left in 0f..1f && eyes.right in 0f..1f &&
            eyes.leftGap in 0f..1f && eyes.rightGap in 0f..1f) {
            val delta = t - (previous ?: t)
            val connected = delta in 1..250
            if (connected) usableMs += delta
            if (delta > 250) slowMs += delta
            samples.add(Sample(connected, t, eyes))
            previous = t
        } else previous = null

        // Re-evaluate at most twice per second, using the same fit for feedback
        // and acceptance. A 4 fps stream can still provide 9 reliable seconds.
        if (elapsed >= 0 && elapsed < nextCheck) return
        nextCheck = (elapsed / 500 + 1) * 500
        val fit = if (samples.size >= 4) fit() else Fit(issue = CalibrationIssue.TRACKING)
        val issue = when {
            elapsed !in 0L..20_750L -> CalibrationIssue.INTERRUPTED
            usableMs < 9_000 && slowMs >= 3_000 -> CalibrationIssue.SLOW_FRAMES
            usableMs < 9_000 && elapsed - usableMs >= 3_000 -> CalibrationIssue.TRACKING
            else -> fit.issue
        }
        val ready = usableMs >= 9_000 && fit.result != null && issue == null
        val finished = (elapsed >= 12_000 && ready) || elapsed >= 20_000 || elapsed < 0
        val extra = elapsed >= 12_000 && !finished
        val left = (if (extra) 20 else 12) - (elapsed / 1000).toInt()
        val seconds = (usableMs / 1000).toInt()
        if (finished) {
            if (ready) profile = fit.result
            command(CalibrationCommand.CANCEL)
        }
        state = CalibrationState(if (finished) 0 else left, profile != null, fit.count, seconds, extra, issue)
    }

    private fun fit(): Fit {
        fun median(values: List<Float>) = values.sorted()[values.size / 2]
        // Pick open frames by eyelid geometry, independently of the scores whose
        // variation we are testing. Keep the entire sequence for counting cycles.
        val leftGap = median(samples.map { it.eyes.leftGap })
        val rightGap = median(samples.map { it.eyes.rightGap })
        if (min(leftGap, rightGap) < .05f) return Fit(issue = CalibrationIssue.REST)
        val open = samples.filter {
            it.eyes.leftGap >= leftGap * .88f && it.eyes.rightGap >= rightGap * .88f
        }
        if (open.size * 2 < samples.size) return Fit(issue = CalibrationIssue.REST)
        val rest = Eyes(median(open.map { it.eyes.left }), median(open.map { it.eyes.right }),
            leftGap, rightGap)
        if (max(rest.left, rest.right) > .45f)
            return Fit(issue = CalibrationIssue.REST)
        val leftNoise = median(open.map { abs(it.eyes.left - rest.left) })
        val rightNoise = median(open.map { abs(it.eyes.right - rest.right) })
        if (max(leftNoise, rightNoise) > .05f) return Fit(issue = CalibrationIssue.NOISE)

        // The eyelid geometry and the model scores can peak a frame apart.
        // Never combine evidence across a missing frame or a tracking break.
        fun narrowed(index: Int, ratio: Float): Boolean {
            fun matches(e: Eyes) = e.leftGap < rest.leftGap * ratio && e.rightGap < rest.rightGap * ratio
            val frame = samples[index]
            if (matches(frame.eyes)) return true
            val before = samples.getOrNull(index - 1)
            if (before != null && frame.connected && frame.time - before.time <= 120 && matches(before.eyes))
                return true
            val after = samples.getOrNull(index + 1)
            return after != null && after.connected && after.time - frame.time <= 120 && matches(after.eyes)
        }

        // Require an open -> bilateral dip -> open cycle. A strong score still
        // needs movement in both eyelid gaps. Weak scores need a deeper dip.
        val left = mutableListOf<Float>()
        val right = mutableListOf<Float>()
        var ready = false
        var lastPeak = samples.first().time - 300
        var onset: Long? = null
        var l = 0f
        var r = 0f
        for (index in samples.indices) {
            val (connected, time, e) = samples[index]
            if (!connected) {
                ready = false
                onset = null
            }
            val dl = e.left - rest.left
            val dr = e.right - rest.right
            if (dl <= max(.06f, 2 * leftNoise) && dr <= max(.06f, 2 * rightNoise) &&
                e.leftGap >= rest.leftGap * .85f && e.rightGap >= rest.rightGap * .85f) {
                val from = onset
                if (from != null && time - from in 12..650 && time - lastPeak >= 300 && l > 0 && r > 0) {
                    left.add(l)
                    right.add(r)
                    lastPeak = time
                }
                onset = null
                ready = true
                l = 0f
                r = 0f
            } else if (ready) {
                if (onset == null) onset = time
                val strong = min(e.left, e.right) >= .55f && min(dl, dr) >= .25f
                if (dl >= max(.10f, 4 * leftNoise) && dr >= max(.10f, 4 * rightNoise) &&
                    narrowed(index, if (strong) .88f else .76f)) {
                    l = max(l, dl)
                    r = max(r, dr)
                }
            }
        }
        if (left.size < 3) return Fit(left.size, CalibrationIssue.BLINKS)
        fun threshold(peaks: List<Float>, noise: Float) =
            max(.60f * median(peaks), 4 * noise).coerceIn(.10f, .30f)
        return Fit(left.size, result = BlinkProfile(rest, threshold(left, leftNoise), threshold(right, rightNoise)))
    }
}
