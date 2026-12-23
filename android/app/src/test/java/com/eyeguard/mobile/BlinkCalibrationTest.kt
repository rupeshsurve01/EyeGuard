package com.eyeguard.mobile

import org.junit.Assert.*
import org.junit.Test

class BlinkCalibrationTest {
    private val open = Eyes(.05f, .06f, .30f, .28f)
    private val soft = Eyes(.17f, .19f, .20f, .19f)
    private val shut = Eyes(.95f, .91f, .035f, .044f)
    private fun practice(t: Long) = t in 1000..9000 && t % 2000L == 1000L

    @Test fun practiceClosuresDoNotInflateOpenEyeNoise() {
        val result = runExercise(BlinkSession()) { t ->
            val score = .03f + (t / 50 % 5) * .03f
            if (t % 1250 in 500..800) shut else open.copy(left = score, right = score)
        }
        assertNull(result.calibration.issue)
        assertTrue(result.calibration.calibrated)
    }

    @Test fun noisyRetryKeepsTheWorkingProfileAndRejectsUnstableOpenEyes() {
        val session = BlinkSession()
        runExercise(session)
        val retry = runExercise(session, 13_000) { t ->
            val score = (t / 50 % 3) * .12f
            if (practice(t)) shut else open.copy(left = score, right = score)
        }
        assertEquals(CalibrationIssue.NOISE, retry.calibration.issue)
        assertTrue(retry.calibration.calibrated)
        assertEquals(1, oneBlink(session, 33_100, soft))
    }

    @Test fun minuteCountdownAfterCalibrationUsesReliableTimeInsteadOfSessionTime() {
        val session = BlinkSession()
        for (t in 0L..122_000L step 100) session.update(t, open)
        val result = runExercise(session, 123_000)
        assertEquals(122L, result.seconds)
        assertNull(result.perMinute)
        assertEquals(60, result.minuteWaitSeconds)
        for (t in 135_100L until 155_100L step 100) session.update(t, open)
        assertEquals(40, session.update(155_100, open).minuteWaitSeconds)
        session.update(155_200, null)
        assertEquals(40, session.update(157_100, open).minuteWaitSeconds)
        for (t in 157_200L until 197_100L step 100) session.update(t, open)
        val complete = session.update(197_100, open)
        assertEquals(0, complete.minuteWaitSeconds)
        assertEquals(0, complete.perMinute)
        assertEquals(182L, complete.seconds)
    }

    @Test fun scoreAndGapCanPeakOneFrameApart() {
        for (offset in listOf(-50L, 50L)) {
            val result = runExercise(BlinkSession()) {
                when {
                    practice(it) -> open.copy(left = .36f, right = .39f)
                    practice(it + offset) -> open.copy(leftGap = .15f, rightGap = .13f)
                    else -> open
                }
            }
            assertTrue(result.calibration.calibrated)
        }
    }

    @Test fun strongBilateralClosureWithModerateGapChangeQualifies() {
        val result = runExercise(BlinkSession()) {
            if (practice(it)) Eyes(.80f, .83f, .25f, .23f) else open
        }
        assertTrue(result.calibration.calibrated)
    }

    @Test fun slowCameraWithClearCyclesAndReliableIntervalsCanCalibrate() {
        val session = BlinkSession()
        session.calibrate(CalibrationCommand.START)
        for (t in 0L until 12_000L step 250) session.update(t, if (practice(t)) shut else open)
        assertTrue(session.update(12_000, open).calibration.calibrated)
    }

    private fun runExercise(
        session: BlinkSession, start: Long = 0,
        sample: (Long) -> Eyes? = { if (practice(it)) soft else open },
    ): Reading {
        session.calibrate(CalibrationCommand.START)
        var reading = Reading()
        for (t in 0L..20_000L step 50) {
            reading = session.update(start + t, sample(t))
            if (!reading.calibration.active) break
        }
        assertFalse(reading.calibration.active)
        return reading
    }

    private fun oneBlink(session: BlinkSession, t: Long, dip: Eyes, rest: Eyes = open): Int {
        session.update(t, rest)
        session.update(t + 17, dip)
        return session.update(t + 34, rest).total
    }

    @Test fun profileEnablesASubtleSingleFrameBlinkAndCanBeReset() {
        val session = BlinkSession()
        assertEquals(0, oneBlink(session, 0, soft))
        val result = runExercise(session, 1000)
        assertTrue(result.calibration.calibrated)
        assertFalse(result.calibration.failed)
        assertEquals(1, oneBlink(session, 13_100, soft))
        session.calibrate(CalibrationCommand.RESET)
        assertEquals(1, oneBlink(session, 14_000, soft))
        assertEquals(2, oneBlink(session, 15_000, shut))
        assertEquals(0, oneBlink(BlinkSession(), 0, soft))
    }

    @Test fun detectorCanLearnSmallerOpenGapsAndElevatedRestScores() {
        val narrow = Eyes(.39f, .37f, .060f, .059f)
        val closed = Eyes(.74f, .72f, .020f, .016f)
        val session = BlinkSession()
        assertEquals(0, oneBlink(session, 0, closed, narrow))
        val result = runExercise(session, 1000) { if (practice(it)) closed else narrow }
        assertTrue(result.calibration.calibrated)
        assertEquals(0, oneBlink(session, 13_040, narrow.copy(left = .56f, right = .56f), narrow))
        assertEquals(1, oneBlink(session, 13_100, closed, narrow))
    }

    @Test fun practiceTimeAndBlinksAreExcludedAndNoReminderCanFire() {
        val session = BlinkSession()
        for (t in 0L..300_000L step 200) session.update(t, open)
        assertEquals(1, oneBlink(session, 300_100, shut))
        val before = session.trackedMs
        session.calibrate(CalibrationCommand.START)
        val policy = SmartReminders()
        for (t in 0L..12_000L step 50) {
            val result = session.update(301_000 + t, if (practice(t)) shut else open)
            assertEquals(1, result.total)
            assertEquals(before, session.trackedMs)
            assertEquals(12 - (t / 1000).toInt(), result.calibration.secondsLeft)
            val sample = session.reminderSample()
            assertFalse(sample.reliable)
            policy.evaluate(sample, 18, ReminderOptions(), t) { error("Practice reminder") }
        }
        assertNull(session.update(313_050, open).perMinute)
        assertEquals(before, session.trackedMs)
        session.update(313_100, open)
        assertEquals(before + 50, session.trackedMs)
    }

    @Test fun rejectsTooFewBlinksHeldClosuresWinksAndScoreOnlySpikes() {
        val badSamples = listOf<(Long) -> Eyes?>(
            { if (practice(it) && it < 4000) shut else open },
            { if (it % 3000 in 1000..1800) shut else open },
            { if (practice(it)) shut.copy(right = open.right, rightGap = open.rightGap) else open },
            { if (practice(it)) open.copy(left = .8f, right = .8f) else open },
            { open },
        )
        for (sample in badSamples) {
            val result = runExercise(BlinkSession(), sample = sample)
            assertTrue(result.calibration.failed)
            assertFalse(result.calibration.calibrated)
        }
    }

    @Test fun rejectsInvalidFramesAndClosuresAcrossMissingSamples() {
        val lost = runExercise(BlinkSession()) {
            when {
                it > 7600L -> null
                practice(it) -> shut
                else -> open
            }
        }
        assertTrue(lost.calibration.failed)
        val broken = runExercise(BlinkSession()) {
            when {
                practice(it) -> shut
                practice(it - 50) -> open.copy(left = Float.NaN)
                else -> open
            }
        }
        assertTrue(broken.calibration.failed)
    }

    @Test fun failedRetryAndCancelKeepTheLastSuccessfulProfile() {
        val session = BlinkSession()
        runExercise(session)
        val retry = runExercise(session, 13_000) { open }
        assertTrue(retry.calibration.failed)
        assertTrue(retry.calibration.calibrated)
        session.calibrate(CalibrationCommand.START)
        session.update(34_000, shut)
        session.calibrate(CalibrationCommand.CANCEL)
        assertEquals(1, oneBlink(session, 34_100, soft))
        assertEquals(CalibrationState(calibrated = true), session.update(34_200, open).calibration)
    }

    @Test fun personalisedDetectionStillRequiresTwoEyesAndAReopening() {
        val session = BlinkSession()
        runExercise(session)
        assertEquals(0, oneBlink(session, 13_000, soft.copy(rightGap = open.rightGap)))
        assertEquals(0, oneBlink(session, 14_000, soft.copy(right = open.right)))
        assertEquals(0, oneBlink(session, 15_000, open.copy(left = .17f, right = .19f)))
        assertEquals(0, session.update(15_100, soft).total)
        assertEquals(0, session.update(15_150, null).total)
        assertEquals(0, session.update(15_200, open).total)
    }

    @Test fun threeClearBlinksSufficeAndAChangedPoseCannotTriggerTheExtraPath() {
        val session = BlinkSession()
        val result = runExercise(session) { if (practice(it) && it <= 5000) soft else open }
        assertTrue(result.calibration.calibrated)
        val tilted = open.copy(leftGap = .18f, rightGap = .16f)
        assertEquals(0, oneBlink(session, 13_000, soft.copy(leftGap = .12f, rightGap = .11f), tilted))
    }

    @Test fun showsLiveProgressAndAllowsALateThirdBlink() {
        val session = BlinkSession()
        session.calibrate(CalibrationCommand.START)
        for (t in 0L..13_500L step 50) {
            val result = session.update(t, if (t == 1000L || t == 3000L || t == 13_000L) shut else open)
            if (t == 1500L) assertEquals(1, result.calibration.clearBlinks)
            if (t == 12_000L) {
                assertTrue(result.calibration.extraTime)
                assertEquals(2, result.calibration.clearBlinks)
                assertEquals(8, result.calibration.secondsLeft)
            }
            if (t == 13_500L) {
                assertTrue(result.calibration.calibrated)
                assertFalse(result.calibration.active)
                assertEquals(3, result.calibration.clearBlinks)
            }
            assertEquals(0, result.total)
            assertFalse(session.reminderSample().reliable)
        }
        assertEquals(0L, session.trackedMs)
    }

    @Test fun diagnosesMissingTrackingNoisySignalsAndPoorRestPose() {
        val missing = runExercise(BlinkSession()) { null }
        assertEquals(CalibrationIssue.TRACKING, missing.calibration.issue)
        assertEquals(0, missing.calibration.usableSeconds)
        val unstable = runExercise(BlinkSession()) {
            val score = (it / 50 % 3) * .10f
            open.copy(left = score, right = score)
        }
        assertEquals(CalibrationIssue.NOISE, unstable.calibration.issue)
        assertEquals(CalibrationIssue.REST, runExercise(BlinkSession()) { shut }.calibration.issue)
        val two = runExercise(BlinkSession()) { if (practice(it) && it < 4000) soft else open }
        assertEquals(CalibrationIssue.BLINKS, two.calibration.issue)
        assertEquals(2, two.calibration.clearBlinks)
    }

    @Test fun tooSlowOrInterruptedCameraGetsItsOwnReason() {
        val session = BlinkSession()
        session.calibrate(CalibrationCommand.START)
        for (t in 0L until 20_000L step 400) session.update(t, open)
        assertEquals(CalibrationIssue.SLOW_FRAMES, session.update(20_000, open).calibration.issue)
        session.calibrate(CalibrationCommand.START)
        session.update(21_000, open)
        assertEquals(CalibrationIssue.INTERRUPTED, session.update(44_000, open).calibration.issue)
    }

    @Test fun delayedEvidenceCannotCrossTrackingLossOrSpanUnrelatedMovements() {
        for (gap in listOf(100L, 200L)) {
            val result = runExercise(BlinkSession()) {
                when {
                    practice(it) -> open.copy(left = .65f, right = .68f)
                    gap == 100L && practice(it - 50) -> null
                    practice(it - gap) -> open.copy(leftGap = .12f, rightGap = .14f)
                    else -> open
                }
            }
            assertEquals(CalibrationIssue.BLINKS, result.calibration.issue)
            assertEquals(0, result.calibration.clearBlinks)
        }
    }
}
