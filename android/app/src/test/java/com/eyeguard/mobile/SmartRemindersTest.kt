package com.eyeguard.mobile

import org.junit.Assert.*
import org.junit.Test

class SmartRemindersTest {
    private var engine = SmartReminders()
    private var settings = ReminderOptions()
    private val messages = mutableListOf<Reminder>()

    private fun check(
        minute: Int, five: Int = 30, two: Int = 12, near: Int? = null,
        reliable: Boolean = true, wall: Int = minute,
    ): Reminder? {
        val count = messages.size
        engine.evaluate(BlinkSample(minute * 60_000L, reliable, five, two),
            near, settings, wall * 60_000L, messages::add)
        return messages.getOrNull(count)
    }

    @Test fun targetAndTrackingGateInitialAlert() {
        assertNull(check(4))
        assertNull(check(5, reliable = false))
        assertNull(check(5, five = 50))
        settings = settings.copy(target = 12)
        assertEquals(ReminderKind.BLINK, check(5, five = 50)?.kind)
    }

    @Test fun lowRateGetsEarlierFollowUpButNeverAtTwoMinutes() {
        check(5)
        assertNull(check(7, two = 6))
        val follow = check(8, two = 6)!!
        assertTrue(follow.title.contains("less often"))
        assertTrue(follow.detail.contains("6 → 3"))
    }

    @Test fun steadyRateWaitsFiveAndRisingRateWaitsSevenMinutes() {
        check(5)
        assertNull(check(9))
        assertEquals(ReminderKind.BLINK, check(10)?.kind)
        assertNull(check(15, two = 16))
        assertTrue(check(17, two = 16)!!.title.contains("more often"))
    }

    @Test fun recoveryPostsOnceThenWaitsForAFreshWindow() {
        check(5)
        assertNull(check(6, two = 24))
        val result = check(7, two = 24)!!
        assertEquals(ReminderKind.RECOVERY, result.kind)
        assertTrue(result.detail.contains("6 → 12"))
        assertNull(check(9, two = 24))
        assertNull(check(11))
        assertEquals(ReminderKind.BLINK, check(12)?.kind)
    }

    @Test fun mutedRecoveryAlsoEndsTheFollowUp() {
        settings = settings.copy(recovery = false)
        check(5)
        assertNull(check(7, two = 20))
        assertNull(check(10, two = 0))
        assertEquals(1, messages.size)
    }

    @Test fun shortGapsPauseChecksAndLongAbsenceResetsTheComparison() {
        check(5)
        assertNull(check(6, two = 0, wall = 9))
        assertNull(check(0, wall = 10))
        assertNull(check(3, two = 0, wall = 13))
        assertFalse(check(5, wall = 15)!!.detail.contains("→"))
    }

    @Test fun thirdAlertStartsQuietTimeEvenAcrossRestarts() {
        for (minute in listOf(5, 8, 11)) assertNotNull(check(minute, five = 0, two = 0))
        engine = SmartReminders(engine.history)
        assertNull(check(14, near = 15, wall = 25))
        assertEquals(ReminderKind.DISTANCE, check(15, near = 15, wall = 26)?.kind)
    }

    @Test fun distanceWinsTiesAndCooldownSurvivesRestart() {
        assertEquals(ReminderKind.DISTANCE, check(5, near = 21)?.kind)
        assertNull(check(6))
        assertEquals(ReminderKind.BLINK, check(7)?.kind)
        engine = SmartReminders(engine.history)
        assertNull(check(19, five = 60, near = 21))
        assertEquals(ReminderKind.DISTANCE, check(20, five = 60, near = 21)?.kind)
    }

    @Test fun independentSwitchesAndDisabledChannelsDoNotConsumeBudget() {
        settings = settings.copy(blink = false, distance = false)
        assertNull(check(5, near = 18))
        settings = settings.copy(distance = true)
        assertNull(check(6, near = 30))
        engine.evaluate(BlinkSample(360_000, true, 0, 0), 19, settings, 360_000) { false }
        assertTrue(engine.history.times.isEmpty())
        assertEquals(ReminderKind.DISTANCE, check(7, near = 19)?.kind)
    }

    @Test fun distanceRequiresSustainedReadingsAndUsesStrictBoundaries() {
        for ((cm, duration) in listOf(19f to 15_000L, 20f to 30_000L, 29f to 30_000L)) {
            val timer = ProximityTimer()
            for (t in 0L until duration step 100) assertFalse(timer.update(t, cm, 30))
            assertTrue(timer.update(duration, cm, 30))
            assertFalse(timer.update(duration + 100, 30f, 30))
        }
    }

    @Test fun briefDropoutsDoNotAddTimeOrSendAnAlert() {
        val timer = ProximityTimer()
        for (t in 0L..14_900L step 100) assertFalse(timer.update(t, 18f, 30))
        assertFalse(timer.update(15_000, null, 30))
        assertFalse(timer.update(15_200, 18f, 30))
        assertTrue(timer.update(15_300, 18f, 30))
        assertFalse(timer.update(15_400, null, 30))
        assertFalse(timer.update(15_500, Float.NaN, 30))
    }

    @Test fun limitsAndInterruptionsResetProximity() {
        val timer = ProximityTimer()
        for (t in 0L..15_000L step 100) timer.update(t, 18f, 30)
        assertFalse(timer.update(15_100, 18f, 35))
        for (t in 15_200L..30_200L step 100) timer.update(t, 18f, 35)
        assertFalse(timer.update(30_300, 18f, null))
        assertFalse(timer.update(30_400, 18f, 35))
        for (t in 30_500L..45_500L step 100) timer.update(t, 18f, 35)
        assertFalse(timer.update(48_000, 18f, 35))
    }
}
