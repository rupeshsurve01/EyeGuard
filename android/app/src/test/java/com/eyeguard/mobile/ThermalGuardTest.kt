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

    @Test fun visibleFaceHasNoAppThermalFrameLimitThroughCritical() {
        val guard = ThermalGuard()
        val pacer = FramePacer()
        for (status in 0..4) {
            val mode = guard.update(thermalReading(status))
            assertEquals(Capture.ACTIVE, allowedCapture(Capture.ACTIVE, mode, userPaused = false))
            for (frame in 0 until 60) {
                assertTrue(pacer.accept(status * 1000L + frame * 1000L / 60, background = true))
                pacer.observedFace(true)
            }
        }
    }

    @Test fun labelsMatchAndroidStatusCodes() {
        val labels = listOf("Normal", "Light", "Moderate", "Severe", "Critical", "Emergency", "Shutdown")
        labels.forEachIndexed { code, label ->
            val reading = requireNotNull(thermalReading(code))
            assertEquals(code, reading.status)
            assertEquals(label, reading.label)
        }
    }

    @Test fun emergencyAndShutdownPauseEvenAtSessionStart() {
        for (code in 5..6) {
            val guard = ThermalGuard()
            assertEquals(ThermalMode.PAUSED, guard.update(thermalReading(code)))
            assertEquals(Capture.PAUSED, allowedCapture(Capture.ACTIVE, guard.mode, userPaused = false))
        }
    }

    @Test fun firstReadingOfFourOrLowerResumesWithoutDelay() {
        for (hot in 5..6) for (recovered in 0..4) {
            val guard = ThermalGuard()
            guard.update(thermalReading(hot))
            assertEquals(ThermalMode.NORMAL, guard.update(thermalReading(recovered)))
            val unlocked = screenTransition(Capture.PAUSED, true, true, false)
            assertEquals(Capture.ACTIVE, allowedCapture(unlocked, guard.mode, userPaused = false))
        }
    }

    @Test fun everyCrossingOfTheEmergencyBoundaryTakesEffect() {
        val guard = ThermalGuard()
        for (status in listOf(4, 5, 6, 5, 4, 5, 4, 3, 0)) {
            val expected = if (status >= 5) ThermalMode.PAUSED else ThermalMode.NORMAL
            assertEquals(expected, guard.update(thermalReading(status)))
        }
    }

    @Test fun missingOrInvalidReadingsCannotRestartTheCamera() {
        val guard = ThermalGuard()
        assertEquals(ThermalMode.NORMAL, guard.update(null))
        assertNull(guard.peak)
        guard.update(ThermalReading.EMERGENCY)
        assertEquals(ThermalMode.PAUSED, guard.update(null))
        assertEquals(ThermalMode.PAUSED, guard.update(thermalReading(-1)))
        assertEquals(ThermalMode.PAUSED, guard.update(thermalReading(7)))
        assertEquals(ThermalMode.NORMAL, guard.update(ThermalReading.CRITICAL))
    }

    @Test fun peakSurvivesCoolingAndIsSeparateForEachSession() {
        val guard = ThermalGuard()
        for (code in listOf(1, 3, 5, 2, 0)) guard.update(thermalReading(code))
        guard.update(null)
        assertEquals(5, guard.peak)
        val next = ThermalGuard()
        next.update(ThermalReading.NORMAL)
        assertEquals(0, next.peak)
    }

    @Test fun thermalRecoveryCannotBypassLockOrRestartStoppedSession() {
        val guard = ThermalGuard()
        guard.update(ThermalReading.EMERGENCY)
        assertEquals(Capture.PAUSED, allowedCapture(
            screenTransition(Capture.ACTIVE, false, true, false), guard.mode, userPaused = false))
        assertEquals(Capture.STOPPED, allowedCapture(
            screenTransition(Capture.PAUSED, false, false, false), guard.mode, userPaused = false))
        guard.update(ThermalReading.CRITICAL)
        assertEquals(Capture.PAUSED, allowedCapture(
            screenTransition(Capture.PAUSED, true, true, true), guard.mode, userPaused = false))
        assertEquals(Capture.ACTIVE, allowedCapture(
            screenTransition(Capture.PAUSED, true, true, false), guard.mode, userPaused = false))
        assertEquals(Capture.STOPPED, allowedCapture(
            screenTransition(Capture.STOPPED, true, true, false), guard.mode, userPaused = false))
    }
}
