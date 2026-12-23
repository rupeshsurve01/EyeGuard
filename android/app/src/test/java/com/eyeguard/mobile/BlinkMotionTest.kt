package com.eyeguard.mobile

import org.junit.Assert.*
import org.junit.Test

class BlinkMotionTest {
    private fun eyes(score: Float, gap: Float) = Eyes(score, score, gap, gap)
    private val open = eyes(.05f, .29f)
    private val shut = eyes(.92f, .035f)
    private val raised = eyes(.62f, .14f)

    @Test fun acceptsBothOrdersOfAdjacentBilateralPeaksOnlyAfterReopening() {
        for (step in listOf(17L, 33L)) for (reverse in listOf(false, true)) {
            val session = BlinkSession()
            val score = eyes(.25f, .29f)
            val gap = eyes(.05f, .18f)
            session.update(0, open, 0f)
            assertEquals(0, session.update(step, if (reverse) score else gap, 0f).total)
            assertEquals(0, session.update(step * 2, if (reverse) gap else score, 0f).total)
            assertEquals(1, session.update(step * 3, open, 0f).total)
            assertEquals(1, session.update(step * 4, open, 0f).total)
            assertEquals(1, session.reminderSample().twoMinuteCount)
        }
    }

    @Test fun adjacentEvidenceCannotCombineWinksMotionOrMissingFrames() {
        for (reason in listOf("wink", "motion", "lost", "late", "one gap", "alternating")) {
            val session = BlinkSession()
            val step = if (reason == "late") 70L else 33L
            session.update(0, open, 0f)
            val dip = when (reason) {
                "one gap" -> open.copy(leftGap = .13f)
                "alternating" -> open.copy(left = .85f, leftGap = .03f)
                else -> eyes(.05f, .18f)
            }
            session.update(step, dip, if (reason == "motion") .08f else 0f)
            val score = when (reason) {
                "wink" -> open.copy(left = .25f)
                "alternating" -> open.copy(right = .85f, rightGap = .03f)
                "lost" -> null
                else -> eyes(.25f, .29f)
            }
            session.update(step * 2, score, 0f)
            assertEquals(reason, 0, session.update(step * 3, open, 0f).total)
        }
    }

    @Test fun learnsNarrowRestAfterTiltAndRejectsTheInterruptedBlink() {
        for (step in listOf(17L, 33L, 67L)) {
            val session = BlinkSession()
            session.update(0, open, 0f)
            session.update(step, shut, 0f)
            for (i in 2..4) assertEquals(0, session.update(i * step, raised, .25f).total)
            session.update(5 * step, shut, .25f)
            assertEquals(1, session.update(6 * step, raised, .25f).total)
            assertEquals(1, session.update(7 * step, open, 0f).total)
            // Keep the cooldown across pose changes. A bounce is still a bounce.
            session.update(8 * step, shut, 0f)
            val count = if (3 * step < 120) 1 else 2
            assertEquals(count, session.update(9 * step, open, 0f).total)
            session.update(9 * step + 200, shut, 0f)
            assertEquals(count + 1, session.update(10 * step + 200, open, 0f).total)
            assertEquals(10 * step + 200, session.trackedMs)
        }
    }

    @Test fun nodsAloneDoNotCountEvenWhenBothScoresRise() {
        for (frames in listOf(1, 6, 12, 24)) {
            val session = BlinkSession()
            for (i in 0..(frames * 2 + 12)) {
                val d = (minOf(i - 4, 8 + 2 * frames - i).toFloat() / frames).coerceIn(0f, 1f)
                val sample = eyes(.06f + .54f * d, .28f - .14f * d)
                assertEquals("step $i of $frames", 0, session.update(i * 33L, sample, .12f * d).total)
            }
        }
    }

    @Test fun fastDoubleBlinksNeedDistinctRecoveriesAndRejectBounce() {
        for (step in listOf(33L, 49L, 67L, 80L, 100L)) {
            val session = BlinkSession()
            session.update(0, open, 0f)
            session.update(step, shut, 0f)
            assertEquals(1, session.update(step * 2, open, 0f).total)
            session.update(step * 3, shut, 0f)
            session.update(step * 4, open, 0f)
            assertEquals(if (step >= 67) 2 else 1, session.update(500, open, 0f).total)
        }
    }

    @Test fun strongBlinksCanHavePartialRecoveryAtRaisedAngle() {
        val session = BlinkSession()
        for (t in 0L..450L step 50) session.update(t, raised, .23f)
        session.update(500, eyes(.94f, .035f), .23f)
        assertEquals(1, session.update(580, eyes(.71f, .10f), .23f).total)
        session.update(660, eyes(.96f, .03f), .23f)
        assertEquals(2, session.update(740, raised, .23f).total)
    }

    @Test fun slowCameraNeedsSteadyPitchAndSharpOnsetForWeakBlink() {
        for (scenario in listOf("blink", "shift", "missing", "squint")) {
            val session = BlinkSession()
            for (t in 0L..600L step 100) session.update(t, eyes(.07f, .29f), .16f)
            if (scenario == "squint") {
                listOf(1, 2, 3, 2, 1, 0).forEachIndexed { i, d ->
                    val sample = eyes(.07f + .08f * d, .29f - .025f * d)
                    assertEquals(0, session.update(700 + 100L * i, sample, .16f).total)
                }
                continue
            }
            session.update(700, eyes(.26f, .23f), .17f)
            session.update(833, if (scenario == "missing") null else eyes(.30f, .22f),
                if (scenario == "shift") .24f else .16f)
            assertEquals(0, session.update(933, eyes(.24f, .24f), .17f).total)
            assertEquals(if (scenario == "blink") 1 else 0,
                session.update(1033, eyes(.09f, .28f), .16f).total)
        }
    }

    @Test fun smallRestNeedsMoreThanWeakFluctuationsAndAlmostClosedIsIgnored() {
        for ((opening, rise, expected) in listOf(
            Triple(.078f, .13f, 0), Triple(.078f, .17f, 1), Triple(.045f, .19f, 0)
        )) {
            val session = BlinkSession()
            val rest = eyes(.6f, opening)
            for (t in 0L..330L step 33) session.update(t, rest, .24f)
            session.update(363, eyes(.6f + rise, opening * .70f), .24f)
            assertEquals(expected, session.update(396, rest, .24f).total)
        }
    }

    @Test fun readsPitchFromForwardAxisAndHandlesUnavailablePose() {
        val pose = FloatArray(16)
        assertNull(headPitch(null))
        assertNull(headPitch(FloatArray(15)))
        assertNull(headPitch(pose))
        pose[10] = 2f
        pose[9] = -2f
        assertEquals(-.785398f, headPitch(pose)!!, .00001f)
        pose[9] = Float.NaN
        assertNull(headPitch(pose))
        val session = BlinkSession()
        session.update(0, open, 0f)
        session.update(33, shut, 0f)
        assertEquals(0, session.update(66, open, null).total)
        session.update(99, shut, null)
        assertEquals(1, session.update(132, open, null).total)
    }

    @Test fun oneAndTwoFrameShallowDipsAtDifferentCameraSpeeds() {
        for (fps in listOf(15, 30, 60)) for (frames in 1..2) {
            val session = BlinkSession()
            for (i in 0..20) {
                val sample = if (i in 15 until 15 + frames) eyes(.22f, .21f) else open
                val reading = session.update(i * 1000L / fps, sample, .2f)
                assertEquals("$fps fps, frame $i", if (i >= 15 + frames) 1 else 0, reading.total)
            }
        }
    }

    @Test fun partialOpeningNeedsMovementInBothSignalsAtHighRestScores() {
        for ((score, gap, expected) in listOf(
            Triple(.98f, .035f, 1), Triple(.89f, .035f, 0), Triple(.98f, .13f, 0)
        )) {
            val session = BlinkSession()
            val rest = eyes(.89f, .14f)
            for (t in 0L..330L step 33) session.update(t, rest, .25f)
            session.update(363, eyes(score, gap), .25f)
            assertEquals(expected, session.update(396, rest, .25f).total)
        }
    }

    @Test fun weakSignalsCannotSpanLostTrackingOrStaleFrames() {
        for (reason in listOf("gap", "lost", "short", "angle")) {
            val session = BlinkSession()
            session.update(0, open, 0f)
            session.update(33, eyes(.23f, .20f), if (reason == "angle") .08f else 0f)
            if (reason == "lost") session.update(50, null, 0f)
            val end = when (reason) {
                "gap" -> 205L
                "short" -> 40L
                else -> 66L
            }
            assertEquals(reason, 0, session.update(end, open, 0f).total)
            assertEquals(reason, 0, session.update(end + 33, open, 0f).total)
        }
    }

    @Test fun timestampRestartDropsOldCooldownAndUnfinishedEvidence() {
        val session = BlinkSession()
        session.update(5000, open, 0f)
        session.update(5033, shut, 0f)
        assertEquals(1, session.update(5066, open, 0f).total)
        session.update(5100, shut, 0f)
        assertEquals(1, session.update(0, open, 0f).total)
        session.update(33, shut, 0f)
        assertEquals(2, session.update(66, open, 0f).total)
    }
}
