package com.eyeguard.mobile

// Called on the camera worker. Only a model result with no face can start
// throttling. A blink, an unreadable iris or a hidden preview cannot.
internal class FramePacer(private val adaptive: Boolean = true) {
    private var missingSince: Long? = null
    private var lastProcessed = -1L
    private var lastDelivered = -1L
    var skipped = 0L
        private set

    fun accept(timeMs: Long): Boolean {
        if (timeMs <= lastDelivered) return false
        if (timeMs - lastDelivered > 1000) missingSince = null
        lastDelivered = timeMs
        val absent = missingSince?.let { timeMs - it } ?: 0L
        val interval = when {
            absent >= 30_000 -> 500L
            absent >= 10_000 -> 200L
            absent >= 2_000 -> 100L
            else -> 0L
        }
        if (timeMs - lastProcessed < interval) {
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
