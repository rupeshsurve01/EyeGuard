package com.eyeguard.mobile

import org.junit.Assert.*
import org.junit.Test

class UnlockWatchTest {
    private var queued: Runnable? = null
    private var delay = 0L
    private var checks = 0
    private var resumes = 0
    private var interactive = false
    private var locked = true
    private var capture = Capture.PAUSED
    private val watch = UnlockWatch(
        post = { task, ms ->
            assertNull("only one pending check", queued)
            queued = task
            delay = ms
        },
        remove = { task -> if (queued === task) queued = null },
        check = {
            checks++
            val next = screenTransition(capture, true, interactive, locked)
            if (capture == Capture.PAUSED && next == Capture.ACTIVE) resumes++
            capture = next
            next
        },
    )

    private fun tick() {
        val task = checkNotNull(queued)
        queued = null
        task.run()
    }

    @Test fun unlockCanFinishAfterTheFirstWakeCheckWithoutAnotherBroadcast() {
        watch.paused()
        interactive = true
        watch.wake()
        for (ms in listOf(100L, 200L, 400L, 800L, 1600L, 2000L, 2000L)) {
            assertEquals(ms, delay)
            tick()
            assertEquals(Capture.PAUSED, capture)
        }
        locked = false
        tick()
        assertEquals(1, resumes)
        assertNull(queued)
        watch.wake()
        assertNull(queued)
    }

    @Test fun missingBothBroadcastsStillResumesFromTheFallback() {
        watch.paused()
        locked = false
        repeat(3) {
            assertEquals(5000L, delay)
            tick()
            assertEquals(0, resumes)
        }
        interactive = true
        tick()
        assertEquals(1, resumes)
        assertNull(queued)
    }

    @Test fun repeatedDisplayEventsDoNotQueueMultipleStarts() {
        watch.paused()
        interactive = true
        locked = false
        repeat(12) { watch.wake() }
        tick()
        assertEquals(1, checks)
        assertEquals(1, resumes)
        assertNull(queued)
    }

    @Test fun relockingDuringUnlockCannotResumeTheCamera() {
        watch.paused()
        interactive = true
        watch.wake()
        tick()
        interactive = false
        watch.paused()
        locked = false
        tick()
        assertEquals(0, resumes)
        assertEquals(5000L, delay)
        interactive = true
        watch.wake()
        tick()
        assertEquals(1, resumes)
    }

    @Test fun stopCancelsQueuedChecksAndAnyLateCallback() {
        watch.paused()
        watch.wake()
        val late = checkNotNull(queued)
        watch.stop()
        interactive = true
        locked = false
        late.run()
        watch.wake()
        assertNull(queued)
        assertEquals(0, checks)
        assertEquals(0, resumes)
    }

    @Test fun stoppedSessionNeverRetries() {
        watch.paused()
        capture = Capture.STOPPED
        tick()
        assertNull(queued)
        assertEquals(0, resumes)
    }
}
