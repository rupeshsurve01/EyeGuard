package com.eyeguard.mobile

import org.junit.Assert.*
import org.junit.Test

class AutomaticMonitoringTest {
    @Test fun aScreenBroadcastCannotStartAStoppedSession() {
        for (auto in listOf(true, false)) for (awake in listOf(true, false)) {
            for (locked in listOf(true, false)) {
                assertEquals(Capture.STOPPED, screenTransition(Capture.STOPPED, auto, awake, locked))
            }
        }
    }

    @Test fun manualScreenOffEndsSessionEvenWithoutALockCode() {
        val off = screenTransition(Capture.ACTIVE, false, false, false)
        assertEquals(Capture.STOPPED, off)
        assertEquals(Capture.STOPPED, screenTransition(off, false, true, false))
        assertEquals(Capture.STOPPED, screenTransition(Capture.ACTIVE, false, true, true))
    }

    @Test fun automaticRequiresAwakeAndUnlocked() {
        var state = Capture.ACTIVE
        repeat(5) {
            state = screenTransition(state, true, false, false)
            assertEquals(Capture.PAUSED, state)
            state = screenTransition(state, true, false, true)
            assertEquals(Capture.PAUSED, state)
            state = screenTransition(state, true, true, true)
            assertEquals(Capture.PAUSED, state)
            state = screenTransition(state, true, true, false)
            assertEquals(Capture.ACTIVE, state)
            assertEquals(state, screenTransition(state, true, true, false))
        }
    }

    @Test fun lockDropsPendingBlinkAndNeverCountsLockedTime() {
        val open = Eyes(.04f, .05f, .30f, .31f)
        val shut = Eyes(.88f, .9f, .03f, .04f)
        val session = BlinkSession()
        session.update(0, open)
        session.update(40, shut)
        session.update(80, open)
        for (t in 120L..62400L step 40) session.update(t, open)
        val last = session.update(62440, shut)
        assertNotNull(last.perMinute)
        val tracked = session.trackedMs
        session.pause()
        assertFalse(session.reminderSample().reliable)
        assertEquals(0L, session.reminderSample().trackedMs)
        val first = session.update(62500, open)
        assertEquals(1, first.total)
        assertNull(first.perMinute)
        assertEquals(tracked, session.trackedMs)
        session.update(62540, shut)
        assertEquals(2, session.update(62580, open).total)
        session.pause()
        session.update(300000, open)
        assertEquals(tracked + 80, session.trackedMs)
    }

    @Test fun pauseCancelsPracticeAndKeepsTheLastSuccessfulProfile() {
        val open = Eyes(.05f, .06f, .30f, .28f)
        val shut = Eyes(.95f, .91f, .035f, .044f)
        val session = BlinkSession()
        session.calibrate(CalibrationCommand.START)
        for (t in 0L until 12000L step 50) {
            session.update(t, if (t % 2000L == 1000L) shut else open)
        }
        assertTrue(session.update(12000, open).calibration.calibrated)
        session.calibrate(CalibrationCommand.START)
        session.update(14000, open)
        session.pause()
        assertFalse(session.calibrating)
        val next = session.update(20000, open)
        assertTrue(next.calibration.calibrated)
        assertEquals(0L, session.trackedMs)
        assertEquals(0, next.total)
    }

    @Test fun dailyStatsDoNotDuplicateEarlierSessionBlinksAfterUnlock() {
        val day = java.time.LocalDate.of(2026, 12, 23)
        val zone = java.time.ZoneOffset.UTC
        val stats = DailyAccumulator()
        val session = BlinkSession()
        val open = Eyes(.04f, .05f, .30f, .31f)
        val shut = Eyes(.88f, .9f, .03f, .04f)
        fun frame(t: Long, eyes: Eyes) {
            val reading = session.update(t, eyes)
            stats.record(session.trackedMs, reading.total, 40f, 30,
                day.atStartOfDay(zone).toInstant().toEpochMilli() + t, zone)
        }
        for (start in listOf(0L, 20000L, 40000L)) {
            frame(start, open)
            frame(start + 100, shut)
            frame(start + 200, open)
            session.pause()
            val batch = stats.drain(force = true)!!.getValue(day)
            assertEquals(1, batch.blinks)
            assertEquals(200L, batch.trackedMs)
        }
    }
}
