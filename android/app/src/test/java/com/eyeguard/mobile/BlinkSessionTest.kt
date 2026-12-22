package com.eyeguard.mobile

import org.junit.Assert.*
import org.junit.Test

class BlinkSessionTest {
    private val open = Eyes(.05f, .05f, .30f, .30f)
    private val shut = Eyes(.91f, .92f, .04f, .04f)
    private val session = BlinkSession()

    @Test fun blinkRequiresReopening() {
        session.update(0, open)
        assertEquals(0, session.update(35, shut).total)
        assertEquals(0, session.update(68, shut).total)
        assertEquals(1, session.update(99, open).total)
        assertEquals(1, session.update(120, open).total)
    }

    @Test fun startingWithClosedEyesDoesNotCount() {
        session.update(0, shut)
        assertEquals(0, session.update(35, open).total)
    }

    @Test fun geometrySupportsSingleFrameDip() {
        session.update(0, open)
        session.update(17, Eyes(.28f, .31f, .14f, .13f))
        assertEquals(1, session.update(34, open).total)
    }

    @Test fun bothEyesMustCloseAndNoiseCannotCountTwice() {
        session.update(0, open)
        session.update(32, Eyes(.91f, .05f, .05f, .30f))
        assertEquals(0, session.update(64, open).total)
        session.update(100, shut)
        session.update(134, open)
        session.update(175, shut)
        assertEquals(1, session.update(210, open).total)
        session.update(340, shut)
        assertEquals(2, session.update(375, open).total)
    }

    @Test fun rejectsHeldClosure() {
        session.update(0, open)
        for (t in 50L..750L step 50) session.update(t, shut)
        assertEquals(0, session.update(800, open).total)
    }

    @Test fun lostFaceAndDroppedFramesBreakPendingBlinks() {
        session.update(0, open)
        session.update(100, shut)
        session.update(130, null)
        assertEquals(0, session.update(180, open).total)
        session.update(250, shut)
        assertEquals(0, session.update(550, open).total)
    }

    @Test fun reliableMinuteExcludesTrackingGapsAndExpiresOldBlinks() {
        session.update(0, open)
        session.update(100, shut)
        session.update(200, open)
        session.update(300, null)
        for (t in 1200L..60_900L step 100) assertNull(session.update(t, open).perMinute)
        assertEquals(1, session.update(61_000, open).perMinute)
        assertEquals(0, session.update(61_200, open).perMinute)
        assertNull(session.update(67_000, open).perMinute)
        assertEquals(1, session.update(67_100, open).total)
    }

    @Test fun reminderWaitsFiveMinutesAndOnlyUsesTrackedTime() {
        val policy = SmartReminders()
        val alerts = mutableListOf<Reminder>()
        fun step(t: Long, eyes: Eyes?) {
            session.update(t, eyes)
            policy.evaluate(session.reminderSample(), null, ReminderOptions(), t, alerts::add)
        }
        for (t in 0L until 300_000L step 200) {
            step(t, open)
        }
        assertTrue(alerts.isEmpty())
        step(300_000, open)
        assertEquals(1, alerts.size)
        for (t in 300_200L..500_000L step 200) step(t, null)
        step(500_200, open)
        assertEquals(0L, session.reminderSample().trackedMs)
        assertEquals(1, alerts.size)
    }

    @Test fun tenPerMinuteDoesNotTrigger() {
        for (t in 0L..300_000L step 100)
            session.update(t, if (t % 6000 == 3000L) shut else open)
        assertEquals(50, session.update(300_100, open).total)
        assertEquals(20, session.reminderSample().twoMinuteCount)
        SmartReminders().evaluate(session.reminderSample(), null, ReminderOptions(), 300_100) {
            error("At the target rate no alert should be posted")
        }
    }

    @Test fun geometryIsIndependentOfScaleAndRoll() {
        fun p(x: Int, y: Int) = Point(x.toFloat(), y.toFloat())
        assertEquals(.2f, eyeRatio(p(0,0),p(2,1),p(8,1),p(10,0),p(8,-1),p(2,-1))!!, .001f)
        assertEquals(.2f, eyeRatio(p(0,0),p(-2,4),p(-2,16),p(0,20),p(2,16),p(2,4))!!, .001f)
        assertNull(eyeRatio(p(0,0),p(1,1),p(2,1),p(3,0),p(2,-1),p(1,-1)))
    }
}
