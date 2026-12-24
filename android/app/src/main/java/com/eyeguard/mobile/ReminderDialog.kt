package com.eyeguard.mobile

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlin.math.roundToInt

@Composable
internal fun ReminderDialog(dismiss: () -> Unit) {
    val context = LocalContext.current
    val store = remember(context) { ReminderStore(context) }
    val saved = remember(store) { store.options() }
    var options by remember(saved) { mutableStateOf(saved) }
    val progress by MonitorService.reminderProgress.collectAsStateWithLifecycle()
    AlertDialog(
        onDismissRequest = dismiss,
        title = { Text("Smart reminders") },
        text = {
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState())) {
                ReminderTests()
                if (options != saved) {
                    Text("Save to apply changes.", style = MaterialTheme.typography.bodySmall)
                } else progress?.let { live ->
                    if (saved.blink) Text("Blink · ${live.blink}", style = MaterialTheme.typography.bodySmall)
                    if (saved.distance) Text("Distance · ${live.distance}", style = MaterialTheme.typography.bodySmall)
                }
                HorizontalDivider(Modifier.padding(vertical = 8.dp))
                ReminderSwitch("Blink reminders", options.blink) { options = options.copy(blink = it) }
                if (options.blink) {
                    Text("Below ${options.target} blinks/min over 5 tracked minutes")
                    Slider(value = options.target.toFloat(), onValueChange = {
                        options = options.copy(target = it.roundToInt())
                    }, valueRange = 6f..16f, steps = 9, modifier = Modifier.semantics {
                        contentDescription = "Blink target per minute"
                    })
                    ReminderSwitch("Let me know when I recover", options.recovery) {
                        options = options.copy(recovery = it)
                    }
                }
                HorizontalDivider(Modifier.padding(vertical = 8.dp))
                ReminderSwitch("Distance reminders", options.distance) { options = options.copy(distance = it) }
                if (options.distance) {
                    Text("Below ${options.limitCm} cm for 30 seconds or below 20 cm for 15 seconds")
                    Slider(value = options.limitCm.toFloat(), onValueChange = {
                        options = options.copy(limitCm = (it / 5).roundToInt() * 5)
                    }, valueRange = 25f..45f, steps = 3, modifier = Modifier.semantics {
                        contentDescription = "Distance limit in centimetres"
                    })
                }
                Text("Silent by default. After 3 alerts in 15 minutes, reminders pause for 15 minutes.",
                    style = MaterialTheme.typography.bodySmall)
            }
        },
        confirmButton = { Button(onClick = { store.save(options); dismiss() }) { Text("Save") } },
        dismissButton = { TextButton(onClick = dismiss) { Text("Cancel") } },
    )
}

@Composable
private fun ReminderTests() {
    val context = LocalContext.current
    var selected by rememberSaveable { mutableStateOf(ReminderKind.BLINK) }
    var delivery by rememberSaveable { mutableStateOf<Delivery?>(null) }

    fun sendTest() {
        val sample = if (selected == ReminderKind.DISTANCE) {
            Reminder(selected, "Test · A little more room?", "Try moving your phone back a little.")
        } else {
            Reminder(selected, "Test · A little blink break?", "Look away for a moment and blink gently.")
        }
        delivery = ReminderNotifications.post(context, sample, test = true)
    }

    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        if (it) sendTest() else delivery = Delivery.APP_BLOCKED
    }
    fun test(kind: ReminderKind) {
        selected = kind
        delivery = null
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
            != PackageManager.PERMISSION_GRANTED) {
            permission.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else sendTest()
    }

    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedButton(onClick = { test(ReminderKind.BLINK) }, modifier = Modifier.weight(1f),
            contentPadding = PaddingValues(8.dp)) { Text("Test blink") }
        OutlinedButton(onClick = { test(ReminderKind.DISTANCE) }, modifier = Modifier.weight(1f),
            contentPadding = PaddingValues(8.dp)) { Text("Test distance") }
    }
    delivery?.let { result ->
        val label = if (selected == ReminderKind.DISTANCE) "Distance" else "Blink"
        val message = when (result) {
            Delivery.POSTED -> "$label test sent. No banner? Check pop-up settings or wait 2 minutes before testing again."
            Delivery.POSTED_BELOW_HIGH -> "$label test sent to the panel. Open ${selected.channel.label} and enable pop-ups or high importance."
            Delivery.APP_BLOCKED -> "Allow EyeGuard notifications, then try again."
            Delivery.CHANNEL_BLOCKED -> "$label notifications are off in Android. Turn them on, then try again."
        }
        Text(message, Modifier.semantics { liveRegion = LiveRegionMode.Polite }.padding(top = 8.dp))
        TextButton(onClick = {
            context.startActivity(ReminderNotifications.settings(context, selected, result))
            delivery = null
        }) {
            Text(if (result == Delivery.APP_BLOCKED) "Notification settings"
                else "${selected.channel.label} settings")
        }
    }
}

@Composable
private fun ReminderSwitch(label: String, checked: Boolean, change: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().toggleable(checked, role = Role.Switch, onValueChange = change)
        .heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.weight(1f).padding(end = 8.dp), style = MaterialTheme.typography.titleSmall)
        Switch(checked = checked, onCheckedChange = null)
    }
}
