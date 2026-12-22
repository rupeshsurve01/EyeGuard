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

internal enum class Delivery(val posted: Boolean) {
    POSTED(true), POSTED_BELOW_HIGH(true), APP_BLOCKED(false), CHANNEL_BLOCKED(false)
}

// Keep Android's channel keys stable so updates respect each user's preferences.
// Each test gets its own notification slot. Retesting one never replaces the other.
internal enum class ReminderChannel(val key: String, val label: String, val testId: Int) {
    BLINK("blink", "Blink breaks", 103),
    DISTANCE("distance", "Viewing distance", 104),
}

internal val ReminderKind.channel: ReminderChannel
    get() = when (this) {
        ReminderKind.BLINK, ReminderKind.RECOVERY -> ReminderChannel.BLINK
        ReminderKind.DISTANCE -> ReminderChannel.DISTANCE
    }

internal object ReminderNotifications {
    const val ALERT = 102
    const val DURATION = 12_000L

    internal fun channelStatus(importance: Int?): Delivery = when {
        importance == null || importance == NotificationManager.IMPORTANCE_NONE -> Delivery.CHANNEL_BLOCKED
        importance < NotificationManager.IMPORTANCE_HIGH -> Delivery.POSTED_BELOW_HIGH
        else -> Delivery.POSTED
    }

    fun settings(context: Context, kind: ReminderKind, delivery: Delivery): Intent {
        val appOnly = delivery == Delivery.APP_BLOCKED
        return Intent(if (appOnly) Settings.ACTION_APP_NOTIFICATION_SETTINGS
            else Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).apply {
            putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            if (!appOnly) putExtra(Settings.EXTRA_CHANNEL_ID, kind.channel.key)
        }
    }

    fun post(context: Context, reminder: Reminder, test: Boolean = false): Delivery {
        val manager = context.getSystemService(NotificationManager::class.java)
        if (!manager.areNotificationsEnabled() ||
            (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED)) return Delivery.APP_BLOCKED
        val channel = reminder.kind.channel
        val id = channel.key
        return try {
            var actual = manager.getNotificationChannel(id)
            if (actual == null) {
                // Request a silent banner for new channels. Existing channels remain user-controlled.
                manager.createNotificationChannel(NotificationChannel(id, channel.label, NotificationManager.IMPORTANCE_HIGH)
                    .apply { setSound(null, null); enableVibration(false) })
                actual = manager.getNotificationChannel(id)
            }
            val status = channelStatus(actual?.importance)
            if (!status.posted) return status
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
            manager.notify(if (test) channel.testId else ALERT, notice)
            status
        } catch (_: SecurityException) {
            Delivery.APP_BLOCKED
        }
    }
}
