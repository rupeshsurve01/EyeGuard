package com.eyeguard.mobile

import org.junit.Assert.*
import org.junit.Test

class ThermalGuardTest {
    @Test fun manualPauseSurvivesUnlockAndCoolingUntilResumed() {
        val unlocked = screenTransition(Capture.PAUSED, automatic = true, interactive = true, locked = false)
        for (mode in ThermalMode.entries) {
            assertEquals(Capture.PAUSED, allowedCapture(unlocked, mode, userPaused = true))
            assertEquals(Capture.STOPPED, allowedCapture(Capture.STOPPED, mode, userPaused = true))
            assertEquals(Capture.PAUSED, allowedCapture(Capture.PAUSED, mode, userPaused = false))
        }
        assertEquals(Capture.ACTIVE, allowedCapture(unlocked, ThermalMode.NORMAL, userPaused = false))
        assertEquals(Capture.PAUSED, allowedCapture(unlocked, ThermalMode.PAUSED, userPaused = false))
    }

    @Test fun backgroundAbsenceSavesChecksButFaceReturnRestoresSampling() {
        val pacer = FramePacer()
        val times = (0L..61_200 step 50).filter { t ->
            val accepted = pacer.accept(t, background = true)
            if (accepted) pacer.observedFace(t >= 60_000)
            accepted
        }
        assertEquals(40, times.count { it in 10_000L until 30_000 })
        assertEquals(30, times.count { it in 30_000L until 60_000 })
        // Reacquisition needs a sampled frame. Once seen, every frame should pass.
        val returned = times.filter { it >= 60_000 }
        assertTrue(returned.first() <= 61_000)
        assertEquals((returned.first()..61_200L step 50).toList(), returned)
    }

    @Test fun thirtyFpsWithVisibleFaceOnlyGetsLimitedDuringHeat() {
        val pacer = FramePacer()
        fun checks(start: Long, limit: Long) = (0 until 1800).count { frame ->
            val accepted = pacer.accept(start + (frame * 1000L / 30), limit, background = true)
            if (accepted) pacer.observedFace(true)
            accepted
        }
        assertEquals(1800, checks(0, 0))
        assertEquals(900, checks(60_000, THERMAL_MIN_INTERVAL_MS))
        assertEquals(1800, checks(120_000, 0))
    }

    @Test fun normalAndModerateDoNotPauseCamera() {
        val guard = ThermalGuard()
        assertEquals(ThermalMode.NORMAL, guard.update(ThermalLevel.COOL, 0))
        assertEquals(ThermalMode.LIMITED, guard.update(ThermalLevel.MODERATE, 100))
        assertEquals(Capture.ACTIVE, allowedCapture(Capture.ACTIVE, guard.mode, userPaused = false))
        assertEquals(ThermalMode.LIMITED, guard.update(ThermalLevel.COOL, 200))
        assertEquals(30_200L, guard.recoveryAt ?: -1L)
        assertEquals(ThermalMode.LIMITED, guard.update(ThermalLevel.COOL, 30_199))
        assertEquals(ThermalMode.NORMAL, guard.update(ThermalLevel.COOL, 30_200))
        assertNull(guard.recoveryAt)
    }

    @Test fun severePausesAndCoolReadingsRestoreFullSpeedSooner() {
        val guard = ThermalGuard()
        assertEquals(ThermalMode.PAUSED, guard.update(ThermalLevel.SEVERE, 0))
        assertEquals(Capture.PAUSED, allowedCapture(Capture.ACTIVE, guard.mode, userPaused = false))
        assertEquals(ThermalMode.PAUSED, guard.update(ThermalLevel.MODERATE, 60_000))
        assertEquals(120_000L, guard.recoveryAt)
        assertEquals(ThermalMode.PAUSED, guard.update(ThermalLevel.COOL, 70_000))
        assertEquals(ThermalMode.PAUSED, guard.update(ThermalLevel.COOL, 99_999))
        assertEquals(ThermalMode.NORMAL, guard.update(ThermalLevel.COOL, 100_000))
    }

    @Test fun moderateRestartsOnlyTheFullSpeedTimer() {
        val guard = ThermalGuard()
        guard.update(ThermalLevel.SEVERE, 0)
        guard.update(ThermalLevel.COOL, 1_000)
        guard.update(ThermalLevel.MODERATE, 30_000)
        assertEquals(61_000L, guard.recoveryAt)
        guard.update(ThermalLevel.COOL, 31_000)
        assertEquals(ThermalMode.PAUSED, guard.update(ThermalLevel.COOL, 60_999))
        assertEquals(ThermalMode.NORMAL, guard.update(ThermalLevel.COOL, 61_000))
    }

    @Test fun missingThermalReadingRestartsRecoveryWindow() {
        val guard = ThermalGuard()
        guard.update(ThermalLevel.SEVERE, 0)
        guard.update(ThermalLevel.COOL, 1_000)
        guard.resetRecovery()
        assertNull(guard.recoveryAt)
        assertEquals(ThermalMode.PAUSED, guard.update(ThermalLevel.COOL, 31_000))
        assertEquals(ThermalMode.NORMAL, guard.update(ThermalLevel.COOL, 61_000))
    }

    @Test fun androidStatusThreeAndAboveAlwaysPause() {
        val guard = ThermalGuard()
        assertNull(thermalReading(-1))
        for (status in 0..6) {
            val sample = requireNotNull(thermalReading(status))
            assertEquals(status, sample.status)
            val expected = when (status) {
                0, 1 -> ThermalMode.NORMAL
                2 -> ThermalMode.LIMITED
                else -> ThermalMode.PAUSED
            }
            assertEquals(expected, guard.update(sample.level, status * 100_000L))
        }
        assertNull(guard.recoveryAt)
    }

    @Test fun prolongedModerateHeatRecoversWithoutAnotherStatusChange() {
        val guard = ThermalGuard()
        guard.update(ThermalLevel.SEVERE, 0)
        for (time in 10_000L..60_000 step 10_000) {
            assertEquals(ThermalMode.PAUSED, guard.update(ThermalLevel.MODERATE, time))
            assertEquals(70_000L, guard.recoveryAt)
        }
        assertEquals(ThermalMode.PAUSED, guard.update(ThermalLevel.MODERATE, 69_999))
        assertEquals(ThermalMode.LIMITED, guard.update(ThermalLevel.MODERATE, 70_000))
        assertNull(guard.recoveryAt)
        assertEquals(ThermalMode.LIMITED, guard.update(ThermalLevel.MODERATE, 3_600_000))
        assertEquals(ThermalMode.PAUSED, guard.update(ThermalLevel.SEVERE, 3_600_001))
    }

    @Test fun fluctuatingBelowSevereResumesLimitedThenCompletesCoolWindow() {
        val guard = ThermalGuard()
        guard.update(ThermalLevel.SEVERE, 0)
        for (i in 1..6) {
            val sample = if (i % 2 == 0) ThermalLevel.COOL else ThermalLevel.MODERATE
            assertEquals(ThermalMode.PAUSED, guard.update(sample, i * 10_000L))
        }
        assertEquals(70_000L, guard.recoveryAt)
        assertEquals(ThermalMode.LIMITED, guard.update(ThermalLevel.COOL, 70_000))
        assertEquals(90_000L, guard.recoveryAt)
        assertEquals(ThermalMode.NORMAL, guard.update(ThermalLevel.COOL, 90_000))
    }

    @Test fun repeatedSevereOrMissingReadingsCannotAdvanceRestart() {
        val guard = ThermalGuard()
        guard.update(ThermalLevel.SEVERE, 0)
        guard.update(ThermalLevel.MODERATE, 10_000)
        guard.update(ThermalLevel.SEVERE, 69_999)
        assertNull(guard.recoveryAt)
        assertEquals(ThermalMode.PAUSED, guard.update(ThermalLevel.MODERATE, 70_000))
        assertEquals(130_000L, guard.recoveryAt)
        guard.resetRecovery()
        assertNull(guard.recoveryAt)
        assertEquals(ThermalMode.PAUSED, guard.update(ThermalLevel.MODERATE, 130_000))
        assertEquals(ThermalMode.LIMITED, guard.update(ThermalLevel.MODERATE, 190_000))
        assertEquals(Capture.PAUSED, allowedCapture(Capture.ACTIVE, guard.mode, userPaused = true))
        assertEquals(Capture.PAUSED, allowedCapture(Capture.PAUSED, guard.mode, userPaused = false))
        assertEquals(Capture.STOPPED, allowedCapture(Capture.STOPPED, guard.mode, userPaused = false))
        assertEquals(Capture.ACTIVE, allowedCapture(Capture.ACTIVE, guard.mode, userPaused = false))
    }

    @Test fun thermalRecoveryCannotBypassLockOrRestartStoppedSession() {
        val guard = ThermalGuard()
        guard.update(ThermalLevel.SEVERE, 0)
        assertEquals(Capture.PAUSED, allowedCapture(
            screenTransition(Capture.ACTIVE, false, true, false), guard.mode, userPaused = false))
        assertEquals(Capture.STOPPED, allowedCapture(
            screenTransition(Capture.PAUSED, false, false, false), guard.mode, userPaused = false))
        guard.update(ThermalLevel.COOL, 100)
        guard.update(ThermalLevel.COOL, 30_100)
        assertEquals(Capture.PAUSED, allowedCapture(
            screenTransition(Capture.PAUSED, true, true, true), guard.mode, userPaused = false))
        assertEquals(Capture.ACTIVE, allowedCapture(
            screenTransition(Capture.PAUSED, true, true, false), guard.mode, userPaused = false))
        assertEquals(Capture.STOPPED, allowedCapture(
            screenTransition(Capture.STOPPED, true, true, false), guard.mode, userPaused = false))
    }

    @Test fun thermalCapAppliesEvenWithTheOptionalAbsentFacePacerDisabled() {
        val pacer = FramePacer(false)
        assertTrue(pacer.accept(0, THERMAL_MIN_INTERVAL_MS))
        assertFalse(pacer.accept(33, THERMAL_MIN_INTERVAL_MS))
        assertTrue(pacer.accept(66, THERMAL_MIN_INTERVAL_MS))
        assertTrue(pacer.accept(99)) // Full-speed sampling restores after cooling.
        assertEquals(1L, pacer.skipped)
    }

    @Test fun absenceThrottlingStillTakesPriorityOverThermalCap() {
        val pacer = FramePacer()
        assertTrue(pacer.accept(0, THERMAL_MIN_INTERVAL_MS))
        pacer.observedFace(false)
        for (t in 66L..1980L step 66L) {
            assertTrue(pacer.accept(t, THERMAL_MIN_INTERVAL_MS))
            pacer.observedFace(false)
        }
        assertFalse(pacer.accept(2_000, THERMAL_MIN_INTERVAL_MS))
        assertFalse(pacer.accept(2_079, THERMAL_MIN_INTERVAL_MS))
        assertTrue(pacer.accept(2_080, THERMAL_MIN_INTERVAL_MS))
    }
}
