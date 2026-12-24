package com.eyeguard.mobile

import org.junit.Assert.*
import org.junit.Test

class AutomaticRemindersTest {
    private val session = BlinkSession()
    private val open = Eyes(.05f, .05f, .30f, .30f)
    private val closed = Eyes(.9f, .9f, .04f, .04f)
    private val policy = SmartReminders()
    private val alerts = mutableListOf<Reminder>()
    private val options = ReminderOptions()

    private fun frame(t: Long, eyes: Eyes?) {
        session.update(t, eyes)
        if (t % 500 == 0L)
            policy.evaluate(session.reminderSample(), null, options, t, alerts::add)
    }

    @Test fun briefLossPausesBlinkWindowWithoutAddingMissingTime() {
        for (t in 0L..240_000 step 100) frame(t, if (t % 10_000 == 500L) closed else open)
        for (t in 240_100L until 248_000 step 100) frame(t, null)
        for (t in 248_000L until 308_000 step 100) frame(t, open)
        assertTrue(alerts.isEmpty())
        frame(308_000, open)
        assertEquals(300_000L, session.reminderSample().trackedMs)
        assertEquals(24, session.reminderSample().fiveMinuteCount)
        assertEquals(ReminderKind.BLINK, alerts.single().kind)
    }

    @Test fun longAbsenceAndCalibrationRequireFreshEvidence() {
        for (t in 0L..240_000 step 100) frame(t, open)
        frame(280_000, open)
        assertEquals(0L, session.reminderSample().trackedMs)
        for (t in 280_100L..400_000 step 100) frame(t, open)
        session.calibrate(CalibrationCommand.START)
        for (t in 400_100L..413_000 step 100) frame(t, open)
        assertTrue(session.reminderSample().trackedMs < 1_000)
        assertTrue(alerts.isEmpty())
    }

    @Test fun verifiedDistanceDoesNotDependOnBlinkTiming() {
        session.update(0, open)
        session.update(300, open)
        val unreliable = session.reminderSample()
        assertFalse(unreliable.reliable)
        policy.evaluate(unreliable, null, options, 300_000, alerts::add)
        assertTrue(alerts.isEmpty())
        policy.evaluate(unreliable, 24, options, 301_000, alerts::add)
        assertEquals(ReminderKind.DISTANCE, alerts.single().kind)
    }

    @Test fun validCloselySpacedDistanceReadingsWorkBelowFourFps() {
        val timer = ProximityTimer()
        for (t in 0L until 30_000 step 300) assertFalse(timer.update(t, 24f, 30))
        assertTrue(timer.update(30_000, 24f, 30))
    }

    @Test fun blockedBlinkChannelCannotDelayAnEligibleDistanceAlert() {
        val sample = BlinkSample(300_000, true, 0, 0)
        policy.evaluate(sample, null, options, 300_000) { false }
        policy.evaluate(sample, 24, options, 300_500, alerts::add)
        assertEquals(ReminderKind.DISTANCE, alerts.single().kind)
    }

    @Test fun onlyFreshReadingsAtTheCurrentLimitCanTrigger() {
        val timer = ProximityTimer()
        for (t in 0L..30_000 step 100) timer.update(t, 29.8f, 30)
        assertEquals(29, timer.snapshot().dueCm(30))
        assertNull(timer.snapshot().dueCm(35))
        timer.update(30_100, null, 30)
        assertNull(timer.snapshot().dueCm(30))
        timer.update(30_200, 30f, 30)
        assertNull(timer.snapshot().dueCm(30))
    }

    @Test fun liveStatusUsesTheSameTimersAsAutomaticAlerts() {
        val sample = BlinkSample(240_000, true, 20, 10)
        val near = Proximity(30, 24f, 12_100)
        policy.evaluate(sample, null, options, 240_000, alerts::add)
        val first = policy.progress(sample, near, 240_000)
        assertTrue(first.blink.contains("1:00"))
        assertTrue(first.distance.contains("0:13"))
        policy.evaluate(sample, 24, options, 260_000, alerts::add)
        val after = policy.progress(sample, near, 260_000)
        assertTrue(after.blink.contains("2:00"))
        assertTrue(after.distance.contains("15:00"))
        assertEquals(1, alerts.size)
    }

    @Test fun blockedDistanceDoesNotSuppressBlinkOrConsumeCooldown() {
        val sample = BlinkSample(300_000, true, 25, 10)
        policy.evaluate(sample, 22, options, 300_000) {
            it.kind != ReminderKind.DISTANCE && alerts.add(it)
        }
        assertEquals(ReminderKind.BLINK, alerts.single().kind)
        assertEquals(1, policy.history.times.size)
        assertNull(policy.history.distanceAt)
        assertTrue(policy.progress(sample, Proximity(30, 22f, 0), 300_000).distance.contains("blocked"))
    }

    @Test fun reportsOnlyAfterEnoughTrackedTimeEvenAcrossRepeatedGaps() {
        for (t in 0L..330_000 step 100) {
            frame(t, if (t % 60_000 in 50_000L until 58_000L) null else open)
        }
        assertTrue(alerts.isEmpty())
        for (t in 330_100L..349_000 step 100) frame(t, open)
        assertEquals(ReminderKind.BLINK, alerts.single().kind)
    }
}
