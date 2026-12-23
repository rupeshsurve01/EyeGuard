package com.eyeguard.mobile

// Main-thread only. Screen broadcasts are hints, never proof that the
// lock screen has gone away. Keep a single check queued until we resume.
internal class UnlockWatch(
    private val post: (Runnable, Long) -> Unit,
    private val remove: (Runnable) -> Unit,
    private val check: () -> Capture,
) : Runnable {
    private var waiting = false
    private var delay = 0L

    fun paused() {
        waiting = true
        // Handler time excludes deep sleep. This fallback also covers a
        // device that misses both the wake and user-present broadcasts.
        schedule(5_000)
    }

    fun wake() {
        // Repeated display changes must not keep postponing the first check.
        if (waiting && delay != 100L) schedule(100)
    }

    private fun schedule(ms: Long) {
        remove(this)
        delay = ms
        post(this, ms)
    }

    override fun run() {
        if (!waiting) return
        val state = check()
        if (state != Capture.PAUSED) stop()
        else if (waiting) schedule(if (delay >= 2_000) delay else minOf(2_000, delay * 2))
    }

    fun stop() {
        waiting = false
        remove(this)
    }
}
