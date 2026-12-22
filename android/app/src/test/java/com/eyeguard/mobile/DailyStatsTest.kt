package com.eyeguard.mobile

import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId

class DailyStatsTest {
    private val zone = ZoneId.of("Asia/Kolkata")
    private val day = LocalDate.of(2026, 12, 22)
    private val midnight = day.atStartOfDay(zone).toInstant().toEpochMilli()
    private val now = midnight + 60_000
    private val totals = DailyAccumulator()

    @Test fun usesDetectorTimeAndCountsReopeningsOnlyOnceAcrossGaps() {
        val session = BlinkSession()
        val open = Eyes(.05f, .05f, .30f, .30f)
        val shut = Eyes(.91f, .92f, .04f, .04f)
        fun frame(t: Long, eyes: Eyes?) {
            val reading = session.update(t, eyes)
            totals.record(session.trackedMs, reading.total, if (eyes == open) 35f else null, 30, now + t, zone)
        }
        frame(0, open)
        frame(100, shut)
        frame(200, open)
        frame(300, open)
        frame(400, null)
        frame(7_000, open)
        frame(7_100, shut)
        frame(7_200, open)
        frame(8_000, open)
        assertEquals(DailyStats(2, 500, 100, 3500.0, 0), totals.drain(true)!![day])
    }

    @Test fun lostOrHeldDistanceDoesNotCountAsCloseOrDiluteAverage() {
        totals.record(0, 0, 20f, 30, now, zone)
        totals.record(100, 0, 20f, 30, now + 100, zone)
        totals.record(200, 0, null, 30, now + 200, zone)
        totals.record(300, 1, 45f, 30, now + 300, zone)
        totals.record(500, 1, 50f, 30, now + 500, zone)
        totals.record(550, 1, Float.NaN, 30, now + 550, zone)
        val result = totals.drain(true)!!.getValue(day)
        assertEquals(550L, result.trackedMs)
        assertEquals(300L, result.distanceMs)
        assertEquals(100L, result.closeMs)
        assertEquals(40.0, result.averageCm!!, .001)
        assertNull(result.blinkRate)
    }

    @Test fun usesConfiguredLimitAtMeasurementTimeAndStrictBoundary() {
        totals.record(0, 0, 30f, 30, now, zone)
        totals.record(100, 0, 30f, 30, now + 100, zone)
        totals.record(300, 0, 30f, 35, now + 300, zone)
        totals.record(400, 0, 30f, 25, now + 400, zone)
        assertEquals(200L, totals.drain(true)!![day]!!.closeMs)
    }

    @Test fun midnightSplitsElapsedTimeAndUsesReopeningDate() {
        totals.record(0, 0, 28f, 30, midnight - 60, zone)
        totals.record(100, 1, 28f, 30, midnight + 40, zone)
        val result = totals.drain(true)!!
        assertEquals(DailyStats(0, 60, 60, 1680.0, 60), result[day.minusDays(1)])
        assertEquals(DailyStats(1, 40, 40, 1120.0, 40), result[day])
    }

    @Test fun exactMidnightDoesNotLoseOrDuplicateBlink() {
        totals.record(100, 1, null, 30, midnight, zone)
        val result = totals.drain(true)!!
        assertEquals(1, result.getValue(day).blinks)
        assertEquals(100L, result.getValue(day.minusDays(1)).trackedMs)
        assertEquals(1, result.values.sumOf { it.blinks })
    }

    @Test fun clockChangesCannotInflateTrackedTime() {
        totals.record(0, 0, 31f, 30, now, zone)
        totals.record(100, 0, 31f, 30, now + 3_600_000, zone)
        totals.record(200, 1, 31f, 30, now, zone)
        assertEquals(200L, totals.drain(true)!![day]!!.trackedMs)
    }

    @Test fun dayAndTimeZoneChangesRefreshTheCalendarBoundary() {
        totals.record(100, 0, 31f, 30, midnight - 100, zone)
        totals.record(200, 1, 31f, 30, midnight + 100, zone)
        totals.record(300, 1, 31f, 30, midnight + 200, ZoneId.of("UTC"))
        val days = totals.drain(true)!!
        assertEquals(200L, days.getValue(day.minusDays(1)).trackedMs)
        assertEquals(100L, days.getValue(day).trackedMs)
        assertEquals(1, days.getValue(day).blinks)
    }

    @Test fun periodicAndFinalFlushEmitOnlyNewData() {
        for (i in 0L..9L) totals.record(i * 100, 0, 20f, 30, now + i * 100, zone)
        assertNull(totals.drain())
        totals.record(1000, 1, 20f, 30, now + 1000, zone)
        val first = totals.drain()!!.getValue(day)
        assertNull(totals.drain(true))
        totals.record(1150, 1, 20f, 30, now + 1150, zone)
        val last = totals.drain(true)!!.getValue(day)
        assertEquals(DailyStats(1, 1150, 1150, 23000.0, 1150), first + last)
        assertNull(totals.drain(true))
    }

    @Test fun rollingWeekPadsMissingDaysAndExcludesOutsideDates() {
        val values = weekEnding(day, mapOf(
            day.minusDays(6) to DailyStats(5, 60_000), day to DailyStats(10, 60_000),
            day.minusDays(7) to DailyStats(75, 60_000), day.plusDays(1) to DailyStats(11, 60_000)))
        assertEquals(7, values.size)
        assertEquals(day.minusDays(6), values.keys.first())
        assertEquals(day, values.keys.last())
        assertEquals(15, values.values.sumOf { it.blinks })
        assertEquals(DailyStats(), values[day.minusDays(1)])
    }

    @Test fun averagesWeightTrackedAndMeasuredTimeSeparately() {
        val short = DailyStats(12, 60_000, 10_000, 200_000.0, 10_000)
        val long = DailyStats(18, 120_000, 90_000, 3_600_000.0, 0)
        val combined = short + long
        assertEquals(10.0, combined.blinkRate!!, .001)
        assertEquals(38.0, combined.averageCm!!, .001)
        assertEquals(10_000L, combined.closeMs)
    }

    @Test fun missingReadingsAreDifferentFromZero() {
        assertNull(DailyStats().blinkRate)
        assertNull(DailyStats().averageCm)
        assertNull(DailyStats(2, 59_999).blinkRate)
        assertEquals(0.0, DailyStats(0, 60_000).blinkRate!!, .001)
    }
}
