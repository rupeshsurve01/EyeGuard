package com.eyeguard.mobile

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Debug
import android.os.Process
import android.os.SystemClock
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import java.util.Locale
import java.util.concurrent.atomic.AtomicLong

// In-memory debug controls. No readings, images or identifiers go to disk or Logcat.
internal object PerformanceTest {
    val adaptive = MutableStateFlow(true)
    val completedChecks = AtomicLong()
    val summaries = MutableStateFlow<Map<Boolean, String>>(emptyMap())
}

internal data class Battery(val plugged: Boolean, val percent: Int?, val charge: Int?, val temperature: Int?)

internal fun battery(context: Context): Battery? = try {
    context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))?.let { status ->
        val scale = status.getIntExtra(BatteryManager.EXTRA_SCALE, 0)
        val level = status.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val charge = context.getSystemService(BatteryManager::class.java)
            ?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CHARGE_COUNTER)
        Battery(
            status.getIntExtra(BatteryManager.EXTRA_PLUGGED, -1) != 0,
            if (scale > 0 && level in 0..scale) level * 100 / scale else null,
            charge?.takeIf { it > 0 },
            status.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE).takeIf { it != Int.MIN_VALUE },
        )
    }
} catch (_: RuntimeException) {
    null // Battery telemetry is optional on some devices.
}

internal class SessionStats(private val context: Context, private val adaptive: Boolean) {
    private val start = battery(context)
    private val startMs = SystemClock.elapsedRealtime()
    private val startCpu = Process.getElapsedCpuTime()
    private var checks = 0L
    private var inferenceNs = 0L

    fun record(nanos: Long) {
        PerformanceTest.completedChecks.incrementAndGet()
        checks++
        inferenceNs += nanos
    }

    fun finish(skipped: Long) {
        if (checks == 0L) return
        val elapsed = (SystemClock.elapsedRealtime() - startMs).coerceAtLeast(1) / 1000.0
        val cpu = (Process.getElapsedCpuTime() - startCpu) / 1000.0
        val end = battery(context)
        val memory = Debug.getPss() / 1024.0
        fun one(value: Double) = String.format(Locale.ROOT, "%.1f", value)
        val summary = buildString {
            appendLine("${one(elapsed)} s · $checks checks · $skipped skipped")
            appendLine("${one(checks / elapsed)} FPS · ${one(inferenceNs / 1e6 / checks)} ms/check")
            appendLine("CPU ${one(cpu)} s · End PSS ${one(memory)} MiB")
            if (start?.temperature != null && end?.temperature != null)
                appendLine("Battery ${one(start.temperature / 10.0)} → ${one(end.temperature / 10.0)} °C")
            if (start == null || end == null) append("Battery data unavailable")
            else if (start.plugged || end.plugged) append("Unplug before testing battery use")
            else {
                if (start.percent != null && end.percent != null)
                    append("Phone ${start.percent}% → ${end.percent}%")
                if (start.charge != null && end.charge != null && start.charge >= end.charge)
                    append("  ${one((start.charge - end.charge) / 1000.0)} mAh used")
            }
        }
        PerformanceTest.summaries.update { it + (adaptive to summary.trim()) }
    }
}
