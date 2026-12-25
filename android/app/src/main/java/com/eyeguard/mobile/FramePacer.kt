package com.eyeguard.mobile

// Called on the camera worker. Only a model result with no face starts
// absence throttling. A blink, unreadable iris or hidden preview cannot.
// An independent thermal limit may cap the rate while the phone is warm.
internal class FramePacer(private val adaptive: Boolean = true) {
    private var missingSince: Long? = null
    private var lastProcessed = -1L
    private var lastDelivered = -1L
    var skipped = 0L
        private set

    fun accept(timeMs: Long, minimumIntervalMs: Long = 0L, background: Boolean = false): Boolean {
        if (timeMs <= lastDelivered) return false
        if (timeMs - lastDelivered > 1000) missingSince = null
        lastDelivered = timeMs
        val absent = missingSince?.let { timeMs - it } ?: 0L
        val interval = when {
            background && absent >= 30_000 -> 1000L
            background && absent >= 10_000 -> 500L
            absent >= 30_000 -> 500L
            absent >= 10_000 -> 200L
            absent >= 2_000 -> 100L
            else -> 0L
        }
        if (lastProcessed >= 0 && timeMs - lastProcessed < maxOf(interval, minimumIntervalMs)) {
            skipped++
            return false
        }
        lastProcessed = timeMs
        return true
    }

    fun observedFace(present: Boolean) {
        if (present || !adaptive) missingSince = null
        else if (missingSince == null) missingSince = lastProcessed
    }
}
