package com.eyeguard.mobile

import org.junit.Assert.*
import org.junit.Test

class ViewingDistanceTest {
    private val camera = CameraLens(3f, 4f, 3f, 4000, 3000, 4000, 3000)
    private val open = Eyes(.03f, .04f, .29f, .30f)
    private val closed = Eyes(.85f, .9f, .04f, .05f)
    private val straight = FloatArray(16) { if (it % 5 == 0) 1f else 0f }
    private val estimator = ViewingDistance()

    // Synthetic front-facing subject with a 9 cm eye-corner span.
    private fun frame(
        time: Long, cm: Float = 36f, eyes: Eyes? = open, pose: FloatArray? = straight,
        focal: Float? = 480f, irisFactor: Float = 1f, leftFactor: Float = 1f,
        count: Int = 478, portrait: Boolean = false, badPoint: Float? = null,
    ): Distance {
        val w = if (portrait) 480 else 640
        val h = if (portrait) 640 else 480
        val scale = (focal ?: 480f) / cm
        val radius = .585f * scale * irisFactor
        return estimator.update(time, eyes, focal, pose, w, h, count) { i ->
            val dx = when (i) {
                33 -> -4.5f * scale
                263 -> 4.5f * scale
                469 -> -3f * scale - radius
                471 -> -3f * scale + radius
                474 -> 3f * scale - radius * leftFactor
                476 -> 3f * scale + radius * leftFactor
                else -> error("Unexpected landmark $i")
            }
            Point(if (i == 469 && badPoint != null) badPoint else w / 2f + dx, h / 2f)
        }
    }

    private fun warmUp(cm: Float = 36f) {
        for (t in 0L..600L step 100) assertEquals(Distance.Measuring, frame(t, cm))
        assertEquals(Distance.Estimate(cm.toInt()), frame(700, cm))
    }

    @Test fun focalLengthAccountsForResolutionAspectCropAndInactiveMargins() {
        assertEquals(480f, camera.focalPixels(640, 480)!!, .001f)
        assertEquals(960f, camera.focalPixels(1280, 720)!!, .001f)
        assertEquals(480f, camera.focalPixels(480, 480)!!, .001f)
        assertEquals(600f, camera.copy(activeWidth = 3200, activeHeight = 2400)
            .focalPixels(640, 480)!!, .001f)
    }

    @Test fun unusableLensDoesNotGuessCentimetres() {
        assertNull(camera.copy(widthMm = 0f).focalPixels(640, 480))
        assertNull(camera.copy(focalMm = Float.NaN).focalPixels(640, 480))
        assertNull(camera.copy(activeWidth = 4100).focalPixels(640, 480))
        assertEquals(Distance.Unsupported, frame(0, focal = null))
    }

    @Test fun portraitUsesTheSameFocalLengthAsLandscape() {
        for (t in 0L..600L step 100) frame(t, portrait = true)
        assertEquals(Distance.Estimate(36), frame(700, portrait = true))
    }

    @Test fun slowerFramesCanStillProduceAFreshDistanceReminder() {
        val timer = ProximityTimer()
        val session = BlinkSession()
        val policy = SmartReminders()
        val alerts = mutableListOf<Reminder>()
        for (t in 0L..33_000 step 300) {
            frame(t, 24f)
            session.update(t, open)
            timer.update(t, estimator.freshCm, 30)
            policy.evaluate(session.reminderSample(), timer.snapshot().dueCm(30),
                ReminderOptions(), t, alerts::add)
            if (t < 31_800) assertTrue(alerts.isEmpty())
        }
        assertEquals(ReminderKind.DISTANCE, alerts.single().kind)
    }

    @Test fun closeDistancesRemainDistinct() {
        warmUp(15f)
        for (t in 800L..1300L step 100) frame(t, 19f)
        assertEquals(Distance.Estimate(19), frame(1400, 19f))
    }

    @Test fun gazeChangesAndOneBadFrameDoNotMoveReading() {
        warmUp()
        for (t in 800L..1600L step 100)
            assertEquals(Distance.Estimate(36), frame(t, irisFactor = 1.18f))
        assertEquals(Distance.Estimate(36), frame(1700, 20f))
    }

    @Test fun blinkHoldsBrieflyButDoesNotRenewReading() {
        warmUp()
        assertNotNull(estimator.freshCm)
        assertEquals(Distance.Estimate(36), frame(900, eyes = closed))
        assertNull(estimator.freshCm)
        assertEquals(Distance.Measuring, frame(1150, eyes = closed))
    }

    @Test fun trackingLossClearsNumberAndLongGapRelearnsScale() {
        warmUp()
        assertEquals(Distance.Waiting, frame(800, eyes = null))
        assertEquals(Distance.Measuring, frame(2000, irisFactor = 1.2f))
        for (t in 2100L..2700L step 100) frame(t, irisFactor = 1.2f)
        assertEquals(Distance.Estimate(30), frame(2800, irisFactor = 1.2f))
    }

    @Test fun rejectTurnedFacesAndMissingOrInvalidLandmarks() {
        warmUp()
        assertEquals(Distance.Align, frame(800, pose = straight.copyOf().apply { this[2] = .8f }))
        assertEquals(Distance.Align, frame(900, pose = null))
        assertEquals(Distance.Align, frame(1000, count = 468))
        assertEquals(Distance.Align, frame(1100, leftFactor = .6f))
        assertEquals(Distance.Align, frame(1200, badPoint = 0f))
        assertEquals(Distance.Align, frame(1300, badPoint = Float.NaN))
        assertEquals(Distance.Align, frame(1400, cm = 120f))
    }
}
