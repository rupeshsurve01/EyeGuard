package com.eyeguard.mobile

import android.app.NotificationManager
import org.junit.Assert.*
import org.junit.Test

class ReminderNotificationsTest {
    @Test fun blinkAndDistanceTestsDoNotReplaceEachOtherOrLiveAlerts() {
        val blink = ReminderKind.BLINK.channel.testId
        val distance = ReminderKind.DISTANCE.channel.testId
        assertEquals(3, setOf(blink, distance, ReminderNotifications.ALERT).size)
    }

    @Test fun usesExistingAndroidChannelsForTestsAndRealReminders() {
        assertEquals("blink", ReminderKind.BLINK.channel.key)
        assertEquals("distance", ReminderKind.DISTANCE.channel.key)
        assertEquals(ReminderKind.BLINK.channel, ReminderKind.RECOVERY.channel)
    }

    @Test fun lowerImportanceStillCountsAsDeliveredForReminderCooldowns() {
        for (level in listOf(NotificationManager.IMPORTANCE_MIN, NotificationManager.IMPORTANCE_LOW,
            NotificationManager.IMPORTANCE_DEFAULT)) {
            val result = ReminderNotifications.channelStatus(level)
            assertEquals(Delivery.POSTED_BELOW_HIGH, result)
            assertTrue(result.posted)
        }
        assertEquals(Delivery.POSTED, ReminderNotifications.channelStatus(NotificationManager.IMPORTANCE_HIGH))
    }

    @Test fun unavailableChannelsDoNotConsumeReminderBudget() {
        assertFalse(ReminderNotifications.channelStatus(null).posted)
        assertFalse(ReminderNotifications.channelStatus(NotificationManager.IMPORTANCE_NONE).posted)
        assertFalse(Delivery.APP_BLOCKED.posted)
    }
}
