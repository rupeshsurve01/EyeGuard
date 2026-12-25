package com.eyeguard.mobile

// Device-reported thermal state, not a fixed battery-temperature threshold.
internal enum class ThermalLevel { COOL, MODERATE, SEVERE }
internal enum class ThermalMode { NORMAL, LIMITED, PAUSED }

internal const val THERMAL_RECOVERY_MS = 30_000L
internal const val LIMITED_RECOVERY_MS = 60_000L
// A 65 ms minimum spacing is approximately 15 checks/second at most.
internal const val THERMAL_MIN_INTERVAL_MS = 65L

// Two independent deadlines. Alternating light and moderate readings must not
// hold the camera off forever, but only sustained light/normal restores full speed.
internal class ThermalGuard {
    var mode = ThermalMode.NORMAL
        private set
    private var normalAt: Long? = null
    private var limitedAt: Long? = null

    val recoveryAt: Long?
        get() {
            val full = normalAt ?: return limitedAt
            return minOf(full, limitedAt ?: full)
        }

    // An unavailable reading is not evidence of continued cooling.
    fun resetRecovery() {
        normalAt = null
        limitedAt = null
    }

    fun update(level: ThermalLevel, nowMs: Long): ThermalMode {
        if (level == ThermalLevel.SEVERE) {
            mode = ThermalMode.PAUSED
            resetRecovery()
            return mode
        }
        if (mode == ThermalMode.PAUSED && limitedAt == null) {
            limitedAt = nowMs + LIMITED_RECOVERY_MS
        }
        if (level == ThermalLevel.MODERATE) {
            normalAt = null
            if (mode == ThermalMode.NORMAL) mode = ThermalMode.LIMITED
        } else if (mode != ThermalMode.NORMAL && normalAt == null) {
            normalAt = nowMs + THERMAL_RECOVERY_MS
        }
        if (normalAt?.let { nowMs >= it } == true) {
            mode = ThermalMode.NORMAL
            normalAt = null
            limitedAt = null
        } else if (limitedAt?.let { nowMs >= it } == true) {
            mode = ThermalMode.LIMITED
            limitedAt = null
        }
        return mode
    }
}

// A thermal decision may prevent an active camera, but must never bypass a
// stopped session, the screen lock or the manual-session screen-off rule.
internal fun allowedCapture(screenState: Capture, mode: ThermalMode, userPaused: Boolean): Capture =
    if (screenState == Capture.ACTIVE && (userPaused || mode == ThermalMode.PAUSED)) Capture.PAUSED
    else screenState
