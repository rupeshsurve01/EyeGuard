package com.eyeguard.mobile

// Android PowerManager thermal status codes, not temperatures in degrees.
internal enum class ThermalReading(val status: Int, val label: String) {
    NORMAL(0, "Normal"),
    LIGHT(1, "Light"),
    MODERATE(2, "Moderate"),
    SEVERE(3, "Severe"),
    CRITICAL(4, "Critical"),
    EMERGENCY(5, "Emergency"),
    SHUTDOWN(6, "Shutdown"),
}

internal fun thermalReading(status: Int): ThermalReading? =
    ThermalReading.entries.firstOrNull { it.status == status }

internal enum class ThermalMode { NORMAL, PAUSED }

internal class ThermalGuard {
    var mode = ThermalMode.NORMAL
        private set
    var peak: Int? = null
        private set

    fun update(reading: ThermalReading?): ThermalMode {
        // Missing readings must never restart a heat-paused camera.
        if (reading == null) return mode
        peak = maxOf(peak ?: reading.status, reading.status)
        mode = if (reading.status >= ThermalReading.EMERGENCY.status) ThermalMode.PAUSED
            else ThermalMode.NORMAL
        return mode
    }
}

// Thermal recovery cannot override a manual pause, screen lock or ended session.
internal fun allowedCapture(screenState: Capture, mode: ThermalMode, userPaused: Boolean): Capture =
    if (screenState == Capture.ACTIVE && (userPaused || mode == ThermalMode.PAUSED)) Capture.PAUSED
    else screenState
