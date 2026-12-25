package com.eyeguard.mobile

import android.Manifest
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.PowerManager
import androidx.core.content.edit

internal enum class Capture { STOPPED, PAUSED, ACTIVE }

// Only a user action starts a service. Screen broadcasts can change an existing session.
internal fun screenTransition(
    current: Capture, automatic: Boolean, interactive: Boolean, locked: Boolean,
): Capture = when {
    current == Capture.STOPPED -> Capture.STOPPED
    interactive && !locked -> Capture.ACTIVE
    automatic -> Capture.PAUSED
    else -> Capture.STOPPED
}

internal fun Context.captureState(current: Capture, automatic: Boolean, screenOff: Boolean = false): Capture {
    val keyguard = getSystemService(KeyguardManager::class.java)
    val interactive = !screenOff && getSystemService(PowerManager::class.java).isInteractive
    val locked = interactive && (keyguard.isKeyguardLocked || keyguard.isDeviceLocked)
    return screenTransition(current, automatic, interactive, locked)
}

internal fun Context.canMonitor(): Boolean {
    val manager = getSystemService(NotificationManager::class.java)
    return checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED &&
        manager.areNotificationsEnabled() &&
        manager.getNotificationChannel("session")?.importance != NotificationManager.IMPORTANCE_NONE
}

internal const val AUTO_KEY = "automatic"
internal const val ENABLE_AUTO = "com.eyeguard.mobile.ENABLE_AUTO"
internal const val RESUME_AUTO = "com.eyeguard.mobile.RESUME_AUTO"
internal const val PAUSE_SESSION = "com.eyeguard.mobile.PAUSE_SESSION"
internal const val RESUME_SESSION = "com.eyeguard.mobile.RESUME_SESSION"
private const val RESUME_NOTICE = 105

internal val Context.monitoringPreferences get() = getSharedPreferences("monitoring", Context.MODE_PRIVATE)

// If Android reclaims a paused service, opening the app must not restart the camera.
internal var Context.pauseRequested: Boolean
    get() = monitoringPreferences.getBoolean("pauseRequested", false)
    set(value) { monitoringPreferences.edit { putBoolean("pauseRequested", value) } }

internal var Context.automaticMonitoring: Boolean
    get() = monitoringPreferences.getBoolean(AUTO_KEY, false)
    set(value) {
        monitoringPreferences.edit {
            putBoolean(AUTO_KEY, value)
            if (!value) remove("pauseRequested")
        }
        getSystemService(NotificationManager::class.java).cancel(RESUME_NOTICE)
    }

// A boot broadcast cannot start a camera service. The notification tap can.
class RestartReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED && !MonitorService.state.value.active)
            offerResume(context)
    }
}

internal fun offerResume(context: Context) {
    if (!context.automaticMonitoring || !context.canMonitor()) return
    if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
        != PackageManager.PERMISSION_GRANTED) return
    val manager = context.getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(NotificationChannel("session", "Monitoring session",
        NotificationManager.IMPORTANCE_LOW))
    val start = PendingIntent.getForegroundService(context, 2,
        Intent(context, MonitorService::class.java).setAction(RESUME_AUTO), PendingIntent.FLAG_IMMUTABLE)
    val notice = Notification.Builder(context, "session")
        .setSmallIcon(R.drawable.ic_eye)
        .setContentTitle("Resume automatic monitoring")
        .setContentText("Tap to use the front camera while your phone is unlocked.")
        .setContentIntent(start)
        .setAutoCancel(true)
        .build()
    try {
        manager.notify(RESUME_NOTICE, notice)
    } catch (_: SecurityException) {
        // Notification permission can change after the check.
    }
}
