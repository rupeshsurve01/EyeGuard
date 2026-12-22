package com.eyeguard.mobile

import org.junit.Assert.*
import org.junit.Test

class FramePacerTest {
    private fun replay(
        fps: Int, adaptive: Boolean, face: (Long) -> Boolean,
    ): List<Long> {
        val pacer = FramePacer(adaptive)
        val checks = mutableListOf<Long>()
        repeat(fps * 60) { i ->
            val t = i * 1000L / fps
            if (pacer.accept(t)) {
                checks.add(t)
                // Only a processed frame can tell the scheduler a face is back.
                pacer.observedFace(face(t))
            }
        }
        assertEquals(60L * fps, checks.size + pacer.skipped)
        return checks
    }

    @Test fun sixtySecondBenchmarkCountsActualSchedulingDecisions() {
        val full = replay(30, false) { false }
        val empty = replay(30, true) { false }
        val visible = replay(30, true) { true }
        val mixed = replay(30, true) { it < 10_000 || it >= 50_000 }
        println("60 s at 30 FPS: full=${full.size}, visible=${visible.size}, empty=${empty.size}, mixed=${mixed.size}")
        assertEquals(1800, full.size)
        assertEquals(full, visible)
        assertEquals(300, empty.size)
        assertEquals(846, mixed.size)
    }

    @Test fun noFaceStepsThroughAllThreeIntervals() {
        val times = replay(30, true) { false }
        fun assertInterval(start: Long, end: Long, expected: Long) {
            val period = times.filter { it in start until end }
            assertTrue(period.size > 1)
            period.zipWithNext { a, b -> assertEquals(expected, b - a) }
        }
        assertEquals(60, times.count { it < 2000 })
        assertInterval(2000, 10_000, 100)
        assertInterval(10_000, 30_000, 200)
        assertInterval(30_000, 60_000, 500)
    }

    @Test fun faceReturnRestoresEveryDeliveredFrame() {
        for (fps in listOf(15, 30, 60)) {
            val all = replay(fps, false) { true }
            for (back in listOf(3_019L, 11_052L, 45_127L)) {
                val sampled = replay(fps, true) { it >= back }
                val first = sampled.first { it >= back }
                assertTrue(first - back <= 500 + 1000 / fps)
                assertEquals(all.filter { it >= first }, sampled.filter { it >= first })
            }
        }
    }

    @Test fun briefTrackingGapsDoNotAccumulate() {
        val times = replay(30, true) { it % 2000 == 0L }
        assertEquals(1800, times.size)
    }

    @Test fun staleFramesAreRejectedAndInterruptionsRestartAtFullSpeed() {
        val pacer = FramePacer()
        for (t in 0L..35_000L step 50) {
            if (pacer.accept(t)) pacer.observedFace(false)
        }
        val count = pacer.skipped
        assertFalse(pacer.accept(35_000))
        assertFalse(pacer.accept(34_995))
        assertEquals(count, pacer.skipped)
        assertTrue(pacer.accept(37_000))
        pacer.observedFace(false)
        assertTrue(pacer.accept(37_033))
    }

    @Test fun singleFrameBlinkStillCountsAfterAbsenceAndMissingTimeDoesNotAccumulate() {
        val open = Eyes(.04f, .04f, .3f, .3f)
        val shut = Eyes(.9f, .9f, .05f, .05f)
        for (fps in listOf(30, 60)) {
            val session = BlinkSession()
            val stream = replay(fps, true) { it >= 40_000 }
            val returned = stream.indexOfFirst { it >= 40_000 }
            var reading = Reading()
            stream.take(returned + 3).forEachIndexed { index, t ->
                val eyes = when {
                    index < returned -> null
                    index == returned + 1 -> shut
                    else -> open
                }
                reading = session.update(t, eyes)
                assertTrue(session.reminderSample().trackedMs < 300_000)
            }
            assertEquals(1, reading.total)
            assertEquals(0L, reading.seconds)
            assertNull(reading.perMinute)
        }
    }
}
