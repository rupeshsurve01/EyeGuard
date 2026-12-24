package com.eyeguard.mobile

import java.util.Locale

internal data class ReminderOptions(
    val blink: Boolean = true,
    val target: Int = 10,
    val recovery: Boolean = true,
    val distance: Boolean = true,
    val limitCm: Int = 30,
)

internal data class BlinkSample(
    val trackedMs: Long, val reliable: Boolean, val fiveMinuteCount: Int, val twoMinuteCount: Int,
    val eyesVisible: Boolean = reliable,
)

internal enum class ReminderKind { BLINK, RECOVERY, DISTANCE }

internal data class Reminder(val kind: ReminderKind, val title: String, val detail: String)

internal data class ReminderProgress(val blink: String, val distance: String)

private const val MINUTE = 60_000L
private const val QUIET = 15 * MINUTE

// Persist only the times of posted alerts. Tracked time and rates belong to one session.
internal data class AlertHistory(val times: List<Long> = emptyList(), val distanceAt: Long? = null) {
    fun remaining(now: Long, distance: Boolean = false): Long {
        val latest = times.lastOrNull() ?: return 0
        val capped = times.size >= 3 && latest - times.first() < QUIET
        val next = latest + if (capped) QUIET else 2 * MINUTE
        val distanceNext = if (distance && distanceAt != null) distanceAt + QUIET else 0L
        return (maxOf(next, distanceNext) - now).coerceAtLeast(0L)
    }

    fun record(now: Long, kind: ReminderKind) = AlertHistory(
        (times + now).takeLast(3), if (kind == ReminderKind.DISTANCE) now else distanceAt,
    )
}

// Run on every processed camera frame, even if the UI is hidden. A blink can
// pause the timer, but held or missing readings cannot add time or trigger it.
internal data class Proximity(val limit: Int?, val cm: Float?, val remainingMs: Long?) {
    fun dueCm(currentLimit: Int): Int? =
        if (currentLimit == limit && remainingMs == 0L && cm != null && cm < currentLimit)
            cm.toInt() else null
}

internal class ProximityTimer {
    private var limit: Int? = null
    private var previous: Long? = null
    private var lastValid: Long? = null
    private var previousCm: Float? = null
    private var nearMs = 0L
    private var closeMs = 0L

    fun snapshot(): Proximity {
        val cm = previousCm
        val threshold = limit
        val left = when {
            cm == null || threshold == null || cm >= threshold -> null
            cm < 20f -> minOf(30_000 - nearMs, 15_000 - closeMs)
            else -> 30_000 - nearMs
        }
        return Proximity(threshold, cm, left?.coerceAtLeast(0L))
    }

    fun update(time: Long, cm: Float?, threshold: Int?): Boolean {
        val delta = time - (previous ?: time)
        if (threshold != limit || delta !in 1..750 || lastValid?.let { time - it > 2000 } == true) {
            nearMs = 0
            closeMs = 0
            previousCm = null
        }
        limit = threshold
        previous = time
        val prior = previousCm
        if (threshold == null || cm == null || cm !in 5f..150f) {
            previousCm = null
            return false
        }
        lastValid = time
        previousCm = cm
        if (cm >= threshold) nearMs = 0
        else if (prior != null && prior < threshold && delta <= 375) nearMs += delta
        if (cm >= 20f) closeMs = 0
        else if (prior != null && prior < 20f && delta <= 375) closeMs += delta
        return nearMs >= 30_000 || closeMs >= 15_000
    }
}

internal class SmartReminders(initial: AlertHistory = AlertHistory()) {
    var history = initial
        private set
    private data class Checkpoint(val time: Long, val rate: Double)
    private var check: Checkpoint? = null
    private var freshAfter = 0L
    private var previousTracked = 0L
    private var target: Int? = null
    private var blinkRetry = 0L
    private var distanceRetry = 0L

    private fun rate(value: Double) = String.format(Locale.ROOT, "%.1f", value).removeSuffix(".0")

    private fun followUpMs(recent: Double, change: Double, goal: Int) = when {
        change >= 2 -> 7 * MINUTE
        recent < goal / 2.0 -> 3 * MINUTE
        else -> 5 * MINUTE
    }

    // Only requested while the reminder dialog is visible.
    fun progress(sample: BlinkSample, proximity: Proximity, now: Long): ReminderProgress {
        fun clock(ms: Long): String {
            val seconds = (ms + 999) / 1000
            return "${seconds / 60}:${(seconds % 60).toString().padStart(2, '0')}"
        }
        val quiet = history.remaining(now)
        val distanceQuiet = history.remaining(now, distance = true)
        val remaining = maxOf(5 * MINUTE, freshAfter) - sample.trackedMs
        val goal = target
        val recent = sample.twoMinuteCount / 2.0
        val average = sample.fiveMinuteCount / 5.0
        val last = check
        val blink = when {
            goal == null -> "Off"
            now < blinkRetry -> "Delivery blocked. Try Test blink."
            quiet > 0 -> "Cooldown · ${clock(quiet)} left"
            !sample.reliable -> "Waiting for steady tracking"
            remaining > 0 -> "${clock(remaining)} of tracking left"
            average >= goal -> "${rate(average)}/min · At or above target"
            last != null -> {
                val left = last.time + followUpMs(recent, recent - last.rate, goal) - sample.trackedMs
                "${rate(average)}/min · Follow-up in ${clock(left.coerceAtLeast(0))}"
            }
            else -> "${rate(average)}/min · Below target"
        }
        val distance = when {
            now < distanceRetry -> "Delivery blocked. Try Test distance."
            distanceQuiet > 0 -> "Cooldown · ${clock(distanceQuiet)} left"
            proximity.cm == null -> "Waiting for a fresh reading"
            proximity.remainingMs == null -> "At or above your limit"
            else -> "${clock(proximity.remainingMs)} left below your limit"
        }
        return ReminderProgress(blink, distance)
    }

    // Called on the main thread. Only successful posts consume the shared alert budget.
    fun evaluate(
        sample: BlinkSample, nearCm: Int?, options: ReminderOptions, now: Long,
        post: (Reminder) -> Boolean,
    ) {
        val elapsed = sample.trackedMs
        val goal = options.target.takeIf { options.blink }
        if (elapsed < previousTracked || target != goal) {
            check = null
            freshAfter = 0
        }
        previousTracked = elapsed
        target = goal
        if (history.times.lastOrNull()?.let { it > now } == true) history = AlertHistory()
        fun send(reminder: Reminder): Boolean {
            if (!post(reminder)) {
                if (reminder.kind == ReminderKind.DISTANCE) distanceRetry = now + 30_000
                else blinkRetry = now + 30_000
                return false
            }
            history = history.record(now, reminder.kind)
            return true
        }

        val last = check
        val recent = sample.twoMinuteCount / 2.0
        val average = sample.fiveMinuteCount / 5.0
        val since = elapsed - (last?.time ?: 0L)
        val recovered = sample.reliable && goal != null && last != null && since >= 2 * MINUTE && recent >= goal
        if (recovered) {
            check = null
            freshAfter = elapsed + 5 * MINUTE
        }
        if (history.remaining(now) > 0) return
        if (sample.eyesVisible && options.distance && nearCm != null && nearCm < options.limitCm &&
            now >= distanceRetry && history.remaining(now, distance = true) == 0L) {
            if (send(Reminder(ReminderKind.DISTANCE, "Give your eyes a little room",
                    "About $nearCm cm away. Try moving your phone back a little."))) return
        }
        if (!sample.reliable || now < blinkRetry || goal == null || elapsed < 5 * MINUTE) return
        if (recovered && options.recovery) {
            send(Reminder(ReminderKind.RECOVERY, "Your blink rate is back up",
                "${rate(last.rate)} → ${rate(recent)} blinks/min. You’re back at your target."))
            return
        }
        if (elapsed < freshAfter || average >= goal) return
        if (last == null) {
            if (send(Reminder(ReminderKind.BLINK, "A little blink break?",
                    "${rate(average)} blinks/min over 5 min. Look away and blink gently."))) {
                check = Checkpoint(elapsed, average)
            }
            return
        }
        val change = recent - last.rate
        if (since < followUpMs(recent, change, goal)) return
        val title = when {
            change >= 2 -> "You're blinking more often"
            change <= -2 -> "You're blinking less often"
            else -> "Time for a little eye break"
        }
        if (send(Reminder(ReminderKind.BLINK, title,
                "${rate(last.rate)} → ${rate(recent)} blinks/min. Pause and blink gently."))) {
            check = Checkpoint(elapsed, recent)
        }
    }
}
