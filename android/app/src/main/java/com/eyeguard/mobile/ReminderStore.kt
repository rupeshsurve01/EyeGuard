package com.eyeguard.mobile

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import androidx.core.content.edit

internal class ReminderStore(context: Context) {
    val preferences = context.getSharedPreferences("reminders", Context.MODE_PRIVATE)

    fun options() = ReminderOptions(
        blink = preferences.getBoolean("blink", true),
        target = preferences.getInt("target", 10).coerceIn(6, 16),
        recovery = preferences.getBoolean("recovery", true),
        distance = preferences.getBoolean("distance", true),
        limitCm = preferences.getInt("limit", 30).coerceIn(25, 45),
    )

    fun save(options: ReminderOptions) {
        preferences.edit {
            putBoolean("blink", options.blink)
            putInt("target", options.target)
            putBoolean("recovery", options.recovery)
            putBoolean("distance", options.distance)
            putInt("limit", options.limitCm)
        }
    }

    fun history(): AlertHistory {
        val now = System.currentTimeMillis()
        val times = preferences.getString("sent", null).orEmpty().split(',')
            .mapNotNull { it.toLongOrNull() }.filter { it in 1..now }.sorted().takeLast(3)
        return AlertHistory(times, preferences.getLong("distanceAt", 0L).takeIf { it in 1..now })
    }

    fun saveHistory(history: AlertHistory) {
        preferences.edit {
            putString("sent", history.times.joinToString(","))
            putLong("distanceAt", history.distanceAt ?: 0L)
        }
    }
}

internal enum class Delivery { POSTED, APP_BLOCKED, CHANNEL_BLOCKED }

internal object ReminderNotifications {
    const val ALERT = 102
    private const val TEST = 103
    const val DURATION = 12_000L

    private fun channelId(kind: ReminderKind) = if (kind == ReminderKind.DISTANCE) "distance" else "blink"

    fun settings(context: Context, kind: ReminderKind, delivery: Delivery): Intent {
        val appOnly = delivery == Delivery.APP_BLOCKED
        return Intent(if (appOnly) Settings.ACTION_APP_NOTIFICATION_SETTINGS
            else Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).apply {
            putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            if (!appOnly) putExtra(Settings.EXTRA_CHANNEL_ID, channelId(kind))
        }
    }

    fun post(context: Context, reminder: Reminder, test: Boolean = false): Delivery {
        val manager = context.getSystemService(NotificationManager::class.java)
        if (!manager.areNotificationsEnabled() ||
            (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED)) return Delivery.APP_BLOCKED
        val id = channelId(reminder.kind)
        val name = if (reminder.kind == ReminderKind.DISTANCE) "Viewing distance" else "Blink breaks"
        return try {
            if (manager.getNotificationChannel(id) == null) {
                // Request a silent banner for new channels. Existing channels remain user-controlled.
                manager.createNotificationChannel(NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH)
                    .apply { setSound(null, null); enableVibration(false) })
            }
            if (manager.getNotificationChannel(id)?.importance == NotificationManager.IMPORTANCE_NONE)
                return Delivery.CHANNEL_BLOCKED
            val open = PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)
            val notice = Notification.Builder(context, id)
                .setSmallIcon(R.drawable.ic_eye)
                .setColor(0xFF09675B.toInt())
                .setContentIntent(open)
                .setCategory(Notification.CATEGORY_REMINDER)
                .setContentTitle(reminder.title)
                .setContentText(reminder.detail)
                .setStyle(Notification.BigTextStyle().bigText(reminder.detail))
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setAutoCancel(true)
                .apply { if (!test) setTimeoutAfter(DURATION) }
                .build()
            manager.notify(if (test) TEST else ALERT, notice)
            Delivery.POSTED
        } catch (_: SecurityException) {
            Delivery.APP_BLOCKED
        }
    }
}
