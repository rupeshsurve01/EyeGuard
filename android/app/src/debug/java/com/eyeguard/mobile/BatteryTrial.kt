package com.eyeguard.mobile

import java.util.Locale

internal const val TRIAL_MS = 30 * 60_000L
private const val GRACE_MS = 60_000L

internal data class TrialReading(
    val time: Long, val battery: Battery?, val cpuMs: Long, val checks: Long, val trackedSeconds: Long,
)

internal data class TrialResult(
    val detail: String,
    val chargePerHalfHour: Float?,
    val pointsPerHalfHour: Float?,
    val temperatureRise: Float?,
)

internal fun testModeIssue(monitoring: Boolean, state: MonitorState, adaptive: Boolean): String? = when {
    state.thermalPaused -> "Phone cooling down. Repeat this run after recovery."
    state.paused -> "Monitoring paused. Repeat this run."
    state.active != monitoring -> "Monitoring changed during the test."
    monitoring && state.reading.calibration.active -> "Calibration interrupted the test."
    monitoring && !adaptive -> "Enable adaptive processing before the monitored run."
    else -> null
}

internal fun batteryIssue(value: Battery?): String? = when {
    value == null -> "Battery information unavailable."
    value.plugged -> "Unplug your phone and start again."
    value.charge == null && value.percent == null -> "Battery level unavailable."
    else -> null
}

private fun one(value: Number) = String.format(Locale.ROOT, "%.1f", value.toDouble())

// Use the actual interval for rates. Temperature changes describe the real interval.
internal class BatteryTrial(val monitoring: Boolean, val start: TrialReading) {
    private val first = requireNotNull(start.battery)
    private var peak = first.temperature

    fun observe(value: Battery?) {
        value?.temperature?.let { peak = maxOf(peak ?: it, it) }
    }

    fun issue(end: TrialReading): String? {
        batteryIssue(end.battery)?.let { return it }
        val last = checkNotNull(end.battery)
        val elapsed = end.time - start.time
        if (elapsed !in TRIAL_MS..TRIAL_MS + GRACE_MS) return "Timer interrupted. Repeat this run."
        if (!monitoring && end.checks != start.checks) return "Camera activity during the baseline."
        if (monitoring && end.checks <= start.checks) return "No camera frames processed."
        if (first.percent != null && last.percent != null && last.percent > first.percent)
            return "Battery level increased. Repeat this run."
        if (first.charge != null && last.charge != null && last.charge > first.charge)
            return "Charge meter increased. Repeat this run."
        if ((first.charge == null || last.charge == null) && (first.percent == null || last.percent == null))
            return "No matching battery readings."
        return null
    }

    fun result(end: TrialReading, pssKiB: Int): TrialResult {
        require(issue(end) == null)
        val last = checkNotNull(end.battery)
        observe(last)
        val seconds = (end.time - start.time) / 1000f
        val factor = TRIAL_MS.toFloat() / (end.time - start.time)
        val charge = if (first.charge != null && last.charge != null)
            (first.charge - last.charge) / 1000f else null
        val points = if (first.percent != null && last.percent != null)
            first.percent - last.percent else null
        val rise = if (first.temperature != null && last.temperature != null)
            (last.temperature - first.temperature) / 10f else null
        val detail = buildString {
            append("${one(seconds / 60)} min")
            if (points != null) append(" · ${first.percent}% → ${last.percent}%")
            if (charge != null) append(" · ${one(charge)} mAh")
            if (rise != null) {
                append("\nBattery ${one(first.temperature!! / 10f)} → ${one(last.temperature!! / 10f)} °C")
                append(" · peak ${one(checkNotNull(peak) / 10f)} °C")
            } else append("\nBattery temperature unavailable")
            append("\nCPU ${one((end.cpuMs - start.cpuMs) / 1000f)} s · End PSS ${one(pssKiB / 1024f)} MiB")
            if (monitoring) {
                append("\n${one((end.checks - start.checks) / seconds)} FPS · ")
                val tracked = end.trackedSeconds - start.trackedSeconds
                append("${one(tracked / 60f)} min tracked")
                if (tracked < seconds * 0.9f) append("\nLess than 90% tracked. Check for time away from the camera.")
            }
        }
        return TrialResult(detail, charge?.times(factor), points?.times(factor), rise)
    }
}

internal fun comparisonText(off: TrialResult, on: TrialResult): String {
    fun signed(value: Float) = String.format(Locale.ROOT, "%+.1f", value)
    return buildString {
        if (off.chargePerHalfHour != null && on.chargePerHalfHour != null) {
            append("${signed(on.chargePerHalfHour - off.chargePerHalfHour)} mAh per 30 min")
        } else if (off.pointsPerHalfHour != null && on.pointsPerHalfHour != null) {
            append("${signed(on.pointsPerHalfHour - off.pointsPerHalfHour)} percentage points per 30 min")
            append("\nBattery percentages are rounded. Repeat small differences.")
        } else append("No common battery metric. Repeat the runs.")
        if (off.temperatureRise != null && on.temperatureRise != null)
            append("\nDifference in battery warming ${signed(on.temperatureRise - off.temperatureRise)} °C")
    }
}
