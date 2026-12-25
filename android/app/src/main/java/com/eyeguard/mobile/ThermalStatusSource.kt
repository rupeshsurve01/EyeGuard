package com.eyeguard.mobile

import android.content.Context
import android.os.Build
import android.os.PowerManager
import androidx.annotation.RequiresApi
import androidx.core.content.ContextCompat

internal data class ThermalReading(val status: Int, val level: ThermalLevel)

@RequiresApi(29)
internal fun thermalReading(status: Int): ThermalReading? {
    val level = when {
        status >= PowerManager.THERMAL_STATUS_SEVERE -> ThermalLevel.SEVERE
        status >= PowerManager.THERMAL_STATUS_MODERATE -> ThermalLevel.MODERATE
        status >= PowerManager.THERMAL_STATUS_NONE -> ThermalLevel.COOL
        else -> return null
    }
    return ThermalReading(status, level)
}

// Keep Android 10+ calls isolated so older supported devices retain the
// existing monitoring behavior. A missing reading never proves recovery.
internal class ThermalStatusSource(private val context: Context) {
    private val manager = context.getSystemService(PowerManager::class.java)
    private var unregister: (() -> Unit)? = null
    val supported: Boolean get() = Build.VERSION.SDK_INT >= 29

    fun current(): ThermalReading? {
        if (Build.VERSION.SDK_INT < 29) return null
        return try { thermalReading(manager.currentThermalStatus) } catch (_: RuntimeException) { null }
    }

    fun start(onChange: (ThermalReading?) -> Unit) {
        if (Build.VERSION.SDK_INT < 29 || unregister != null) return
        try {
            register(onChange)
        } catch (_: RuntimeException) {
            // Mode checks are also polled while a session is active.
        }
    }

    @RequiresApi(29)
    private fun register(onChange: (ThermalReading?) -> Unit) {
        val listener = PowerManager.OnThermalStatusChangedListener { status ->
            onChange(thermalReading(status))
        }
        manager.addThermalStatusListener(ContextCompat.getMainExecutor(context), listener)
        unregister = { manager.removeThermalStatusListener(listener) }
    }

    fun close() {
        val remove = unregister
        unregister = null
        try { remove?.invoke() } catch (_: RuntimeException) { }
    }
}
