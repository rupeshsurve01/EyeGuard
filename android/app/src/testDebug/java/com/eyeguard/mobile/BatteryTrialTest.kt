package com.eyeguard.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BatteryTrialTest {
    private val initial = Battery(false, 80, 3_400_000, 310)
    private val start = TrialReading(5000L, initial, 900L, 20L, 15L)
    private val end = TrialReading(start.time + TRIAL_MS, Battery(false, 78, 3_320_000, 330), 3400L, 20L, 15L)
    private val baseline = BatteryTrial(false, start)
    private val monitored = BatteryTrial(true, start)
    private val liveEnd = end.copy(battery = Battery(false, 76, 3_220_000, 344), checks = 18_020, trackedSeconds = 1815)

    @Test fun comparesOnMinusOffAndRecordsPeakSeparately() {
        monitored.observe(initial.copy(temperature = 361))
        val on = monitored.result(liveEnd, 2048)
        assertTrue(on.detail.contains("peak 36.1"))
        assertTrue(on.detail.contains("10.0 FPS"))
        assertTrue(on.detail.contains("CPU 2.5 s"))
        assertTrue(on.detail.contains("30.0 min tracked"))
        val delta = comparisonText(baseline.result(end, 2048), on)
        assertTrue(delta.contains("+100.0 mAh"))
        assertTrue(delta.contains("+1.4"))
    }

    @Test fun lateMeasurementUsesActualElapsedTime() {
        val delayed = end.copy(time = end.time + 45_000)
        val result = baseline.result(delayed, 2048)
        assertEquals(80f * 1800 / 1845, result.chargePerHalfHour!!, .001f)
        assertEquals(2f, result.temperatureRise!!, .001f)
    }

    @Test fun missingCounterFallsBackToPercentagePoints() {
        val off = baseline.result(end.copy(battery = Battery(false, 78, null, null)), 2048)
        val delta = comparisonText(off, monitored.result(liveEnd, 2048))
        assertTrue(delta.contains("+2.0 percentage points"))
        assertTrue(!delta.contains("warming"))
        assertTrue(!delta.contains("mAh"))
    }

    @Test fun negativeDifferencesStayNegative() {
        val off = baseline.result(end, 2048)
        val on = monitored.result(liveEnd.copy(battery = initial), 2048)
        assertTrue(comparisonText(off, on).contains("-80.0 mAh"))
    }

    @Test fun incompatibleMetersAreNotCompared() {
        val off = baseline.result(end.copy(battery = initial.copy(percent = null)), 2048)
        val on = monitored.result(liveEnd.copy(battery = initial.copy(charge = null)), 2048)
        assertTrue(comparisonText(off, on).contains("No common"))
    }

    @Test fun rejectsInvalidAndInterruptedReadings() {
        assertNotNull(batteryIssue(null))
        assertNotNull(batteryIssue(initial.copy(plugged = true)))
        assertNotNull(batteryIssue(initial.copy(percent = null, charge = null)))
        assertNotNull(baseline.issue(end.copy(battery = initial.copy(percent = 82))))
        assertNotNull(baseline.issue(end.copy(battery = initial.copy(charge = 3_500_000))))
        assertNotNull(baseline.issue(end.copy(time = end.time - 1)))
        assertNotNull(baseline.issue(end.copy(time = end.time + 60_001)))
    }

    @Test fun requiresModelActivityOnlyDuringMonitoring() {
        assertNotNull(monitored.issue(end))
        assertNotNull(baseline.issue(liveEnd))
        assertNull(baseline.issue(end))
        assertNull(monitored.issue(liveEnd))
        val low = monitored.result(liveEnd.copy(trackedSeconds = 100), 2048)
        assertTrue(low.detail.contains("Less than 90%"))
    }

    @Test fun rejectsModeChangesPausesAndCalibration() {
        val live = MonitorState(active = true)
        assertNull(testModeIssue(true, live, true))
        assertNull(testModeIssue(false, MonitorState(), true))
        assertNotNull(testModeIssue(true, MonitorState(), true))
        assertNotNull(testModeIssue(false, live, true))
        assertNotNull(testModeIssue(true, live, false))
        assertNotNull(testModeIssue(true, live.copy(paused = true), true))
        val calibration = Reading(calibration = CalibrationState(secondsLeft = 5))
        assertNotNull(testModeIssue(true, live.copy(reading = calibration), true))
    }
}
