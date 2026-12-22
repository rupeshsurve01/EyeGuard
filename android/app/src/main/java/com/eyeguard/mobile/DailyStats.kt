package com.eyeguard.mobile

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

internal data class DailyStats(
    val blinks: Int = 0,
    val trackedMs: Long = 0,
    val distanceMs: Long = 0,
    val cmMs: Double = 0.0,
    val closeMs: Long = 0,
) {
    val blinkRate: Double? get() = if (trackedMs >= 60_000) blinks * 60_000.0 / trackedMs else null
    val averageCm: Double? get() = if (distanceMs > 0) cmMs / distanceMs else null

    operator fun plus(other: DailyStats) = DailyStats(
        blinks + other.blinks, trackedMs + other.trackedMs, distanceMs + other.distanceMs,
        cmMs + other.cmMs, closeMs + other.closeMs,
    )
}

internal fun weekEnding(today: LocalDate, days: Map<LocalDate, DailyStats>) =
    (6L downTo 0L).associate { offset ->
        val day = today.minusDays(offset)
        day to (days[day] ?: DailyStats())
    }

// One per camera session. Use the detector's monotonic tracked clock for durations.
// Wall time only decides which local calendar day owns each interval and blink.
internal class DailyAccumulator {
    private var previousTotal = 0
    private var previousMs = 0L
    private var previousCm: Float? = null
    private val pending = mutableMapOf<LocalDate, DailyStats>()
    private var batchMs = 0L
    private var currentZone: ZoneId? = null
    private lateinit var day: LocalDate
    private var midnight = 0L
    private var nextMidnight = 0L

    fun record(
        trackedMs: Long, total: Int, freshCm: Float?, limitCm: Int,
        now: Long, zone: ZoneId,
    ) {
        val elapsed = trackedMs - previousMs
        val blinks = total - previousTotal
        val prior = previousCm
        previousTotal = total
        previousMs = trackedMs
        previousCm = freshCm?.takeIf { it in 5f..150f }
        if (elapsed !in 1L..250L) return

        // Require fresh measurements at both ends. A number held on the gauge
        // during a blink must not count as distance coverage.
        val cm = previousCm?.takeIf { prior != null }?.toDouble()
        fun add(day: LocalDate, ms: Long, count: Int) {
            if (ms == 0L && count == 0) return
            val delta = DailyStats(count, ms, if (cm == null) 0 else ms,
                (cm ?: 0.0) * ms, if (cm != null && cm < limitCm) ms else 0)
            pending[day] = pending[day]?.plus(delta) ?: delta
        }
        // Only recalculate calendar boundaries on a date, clock or time zone change.
        if (zone != currentZone || now < midnight || now >= nextMidnight) {
            day = Instant.ofEpochMilli(now).atZone(zone).toLocalDate()
            midnight = day.atStartOfDay(zone).toInstant().toEpochMilli()
            nextMidnight = day.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
            currentZone = zone
        }
        val before = (midnight - (now - elapsed)).coerceIn(0L, elapsed)
        if (before > 0) add(Instant.ofEpochMilli(midnight - 1).atZone(zone).toLocalDate(), before, 0)
        add(day, elapsed - before, blinks)
        batchMs += elapsed
    }

    // Keep synchronization and database work off the per-frame path.
    fun drain(force: Boolean = false): Map<LocalDate, DailyStats>? {
        if (pending.isEmpty() || (!force && batchMs < 1_000)) return null
        val result = pending.toMap()
        pending.clear()
        batchMs = 0
        return result
    }
}
