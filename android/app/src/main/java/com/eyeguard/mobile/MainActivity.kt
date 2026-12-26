package com.eyeguard.mobile

import android.Manifest
import android.content.Intent
import android.content.SharedPreferences
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.camera.view.PreviewView
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.util.Locale

internal val ink = Color(0xFF153F3C)
internal val pine = Color(0xFF09675B)
internal val muted = Color(0xFF4F6864)
internal val cream = Color(0xFFF5F7F2)

class MainActivity : ComponentActivity() {
    private var needsSettings by mutableStateOf(false)
    private var automatic by mutableStateOf(false)
    private var requestingAuto = false
    private val preferences by lazy { monitoringPreferences }
    private val modeChanged = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
        if (key == AUTO_KEY) automatic = automaticMonitoring
    }
    private val permissions = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) {
        if (canMonitor()) begin(requestingAuto) else needsSettings = true
        requestingAuto = false
    }

    private fun begin(auto: Boolean) {
        try {
            val service = Intent(this, MonitorService::class.java)
            if (auto) service.action = if (automaticMonitoring) RESUME_AUTO else ENABLE_AUTO
            startForegroundService(service)
        } catch (e: RuntimeException) {
            MonitorService.state.value = MonitorState(message = "Could not start. Check permissions and try again.")
        }
    }

    private fun start(auto: Boolean) {
        if (canMonitor()) return begin(auto)
        requestingAuto = auto
        val missing = mutableListOf(Manifest.permission.CAMERA)
        if (Build.VERSION.SDK_INT >= 33) missing.add(Manifest.permission.POST_NOTIFICATIONS)
        permissions.launch(missing.toTypedArray())
    }

    override fun onResume() {
        super.onResume()
        if (canMonitor()) {
            needsSettings = false
            val session = MonitorService.state.value
            if (automaticMonitoring && !pauseRequested && (!session.active || session.paused)) begin(true)
        } else if (automaticMonitoring) needsSettings = true
    }

    private fun stopMonitoring() {
        automaticMonitoring = false
        stopService(Intent(this, MonitorService::class.java))
    }

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putBoolean("requestingAuto", requestingAuto)
        super.onSaveInstanceState(outState)
    }

    override fun onDestroy() {
        preferences.unregisterOnSharedPreferenceChangeListener(modeChanged)
        super.onDestroy()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        requestingAuto = savedInstanceState?.getBoolean("requestingAuto") == true
        automatic = automaticMonitoring
        preferences.registerOnSharedPreferenceChangeListener(modeChanged)
        enableEdgeToEdge()
        setContent {
            val state by MonitorService.state.collectAsStateWithLifecycle()
            MaterialTheme(colorScheme = lightColorScheme(primary = pine, background = cream)) {
                MonitorScreen(state, needsSettings, automatic, onAutomatic = { enabled ->
                    if (enabled) start(true) else stopMonitoring()
                }, onResumeMonitoring = {
                    startService(Intent(this, MonitorService::class.java).setAction(RESUME_SESSION))
                }, onAction = {
                    when {
                        state.active -> stopMonitoring()
                        needsSettings -> startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.parse("package:$packageName")))
                        else -> start(automatic)
                    }
                })
            }
        }
    }
}

@Composable
private fun MonitorScreen(
    state: MonitorState, needsSettings: Boolean, automatic: Boolean,
    onAutomatic: (Boolean) -> Unit, onResumeMonitoring: () -> Unit, onAction: () -> Unit,
) {
    val data = state.reading
    val banner by MonitorService.banner.collectAsStateWithLifecycle()
    var showReminders by rememberSaveable { mutableStateOf(false) }
    if (showReminders) ReminderDialog { showReminders = false }
    var showStats by rememberSaveable { mutableStateOf(false) }
    if (showStats) StatisticsSheet { showStats = false }
    Column(Modifier.fillMaxSize().background(cream).safeDrawingPadding().verticalScroll(rememberScrollState())
        .padding(horizontal = 22.dp, vertical = 18.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Canvas(Modifier.size(34.dp).background(pine, RoundedCornerShape(11.dp))) {
                drawOval(Color.White, Offset(size.width*.17f, size.height*.32f),
                    Size(size.width*.66f, size.height*.36f), style = Stroke(1.8.dp.toPx()))
                drawCircle(Color(0xFFCCEF9F), size.width*.10f)
            }
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text("EyeGuard", color = ink, fontSize = 23.sp, letterSpacing = (-.7).sp,
                    fontWeight = FontWeight.Bold)
                if (BuildConfig.DEBUG) Text("v${BuildConfig.VERSION_NAME}", color = muted, fontSize = 12.sp)
            }
            FilledTonalButton(onClick = { showReminders = true }, enabled = !state.active || !data.calibration.active,
                colors = ButtonDefaults.filledTonalButtonColors(
                    containerColor = Color(0xFFDDEEE5), contentColor = pine),
                contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp)
            ) { Text("Reminders") }
        }
        Spacer(Modifier.height(20.dp))
        Box(Modifier.widthIn(max = 480.dp).fillMaxWidth().aspectRatio(1.40f)
            .clip(RoundedCornerShape(28.dp)).background(ink)) {
            if (state.active && !state.paused) CameraPreview() else Landscape()
            if (state.active) banner?.let { reminder ->
                Column(Modifier.fillMaxWidth().padding(12.dp)
                    .background(ink.copy(alpha = .94f), RoundedCornerShape(18.dp)).padding(14.dp)) {
                    Text(reminder.title, color = Color(0xFFCCEF9F), fontWeight = FontWeight.SemiBold)
                    Text(reminder.detail, color = Color.White, fontSize = 14.sp, lineHeight = 19.sp)
                }
            }
            Row(Modifier.align(Alignment.BottomStart).padding(14.dp)
                .background(ink.copy(alpha = .88f), RoundedCornerShape(18.dp))
                .padding(horizontal = 13.dp, vertical = 7.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(8.dp).background(
                    if (state.active && data.tracking) Color(0xFFB6F394) else Color(0xFFF8D5A7), CircleShape))
                Spacer(Modifier.width(7.dp))
                Text(if (state.active) state.message else "Camera off", fontSize = 13.sp, color = Color.White)
            }
        }
        if (state.active && !state.paused) BlinkCalibrationControls(data) else Spacer(Modifier.height(18.dp))
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(if (state.active) "Live session" else if (data.seconds > 0) "Last session" else "Eye monitor",
                Modifier.weight(1f), color = ink, fontSize = 25.sp,
                fontWeight = FontWeight.SemiBold, letterSpacing = (-.6).sp)
            TextButton(onClick = { showStats = true }, enabled = !state.active || !data.calibration.active) {
                Canvas(Modifier.size(16.dp)) {
                    listOf(.45f, .9f, .65f).forEachIndexed { i, h ->
                        val x = size.width * (i + .5f) / 3
                        drawLine(pine, Offset(x, size.height * (1 - h)), Offset(x, size.height * .92f),
                            strokeWidth = 3.dp.toPx(), cap = StrokeCap.Round)
                    }
                }
                Spacer(Modifier.width(7.dp))
                Text("Statistics")
            }
        }
        Spacer(Modifier.height(6.dp))
        Row(Modifier.fillMaxWidth().background(Color.White, RoundedCornerShape(22.dp))
            .padding(vertical = 21.dp), verticalAlignment = Alignment.CenterVertically) {
            Metric(data.total.toString(), "Blinks")
            DividerLine()
            Metric(data.perMinute?.toString() ?: "–", "Last minute")
            DividerLine()
            Metric(String.format(Locale.ROOT, "%02d:%02d", data.seconds / 60, data.seconds % 60), "Tracked")
        }
        Spacer(Modifier.height(10.dp))
        DistanceGauge(if (state.active) data.distance else Distance.Waiting)
        Spacer(Modifier.height(14.dp))
        val hint = when {
            state.userPaused -> "Camera off. Tap Resume when you want to track again."
            state.thermalPaused -> coolingHint(state)
            state.paused -> "Camera off. Monitoring resumes when you unlock your phone."
            state.active && data.calibration.active -> "Practice blinks and time are excluded from statistics and reminders."
            state.active && !data.tracking -> "Keep both eyes in view with light on your face."
            state.active && data.perMinute == null && data.seconds >= 60 ->
                "The minute count restarted after calibration or a tracking gap. ${data.minuteWaitSeconds}s left."
            state.active && data.perMinute == null -> "Last minute will appear in ${data.minuteWaitSeconds}s of tracking."
            state.active && automatic -> "Monitoring continues in other apps. Stop turns off automatic monitoring."
            state.active -> "You can switch apps. Stop from the notification or turn off the screen."
            needsSettings -> "Allow the camera and session notifications in Settings. Then return here and tap Start."
            state.message != "Ready to start" -> state.message
            else -> "The front camera stays on when you switch apps. Stop from the notification or turn off the screen."
        }
        Text(hint, Modifier.fillMaxWidth(), color = muted, fontSize = 15.sp, lineHeight = 22.sp, minLines = 2)
        Row(Modifier.fillMaxWidth().toggleable(automatic, role = Role.Switch, onValueChange = onAutomatic)
            .padding(vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f).padding(end = 12.dp)) {
                Text("Automatic monitoring", color = ink, fontWeight = FontWeight.SemiBold)
                Text(if (automatic) "Camera pauses on lock and resumes on unlock, even in other apps."
                    else "Use the front camera now and on each unlock, even in other apps.",
                    color = muted, fontSize = 13.sp, lineHeight = 18.sp)
            }
            Switch(checked = automatic, onCheckedChange = null)
        }
        if (state.userPaused) {
            OutlinedButton(onClick = onResumeMonitoring, modifier = Modifier.fillMaxWidth()) {
                Text("Resume monitoring")
            }
            Spacer(Modifier.height(8.dp))
        }
        Button(onClick = onAction, modifier = Modifier.fillMaxWidth().heightIn(min = 58.dp),
            colors = ButtonDefaults.buttonColors(containerColor = if (state.active) ink else pine),
            shape = RoundedCornerShape(18.dp)) {
            Text(when {
                state.active -> "Stop monitoring"
                needsSettings -> "Open settings"
                else -> "Start monitoring"
            }, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
        }
        Spacer(Modifier.height(14.dp))
        Text("Video stays on your phone and is never saved.", color = muted,
            fontSize = 13.sp, textAlign = TextAlign.Center)
        if (BuildConfig.DEBUG) PerformancePanel(state)
    }
}

private fun coolingHint(state: MonitorState): String {
    val status = state.thermalStatusCode ?: return "Camera paused. Waiting for a heat reading from Android."
    return "Heat level $status. Monitoring resumes at level 4 or lower when your phone is unlocked."
}

@Composable
private fun BlinkCalibrationControls(reading: Reading) {
    val calibration = reading.calibration
    var confirm by rememberSaveable { mutableStateOf(false) }
    fun send(command: CalibrationCommand) {
        MonitorService.calibrationCommands.tryEmit(command)
        confirm = false
    }
    if (confirm) {
        AlertDialog(
            onDismissRequest = { confirm = false },
            title = { Text("Personalise blink detection") },
            text = {
                Text("Hold your phone at eye level. Look ahead and blink gently, one at a time. EyeGuard needs 3 clear blinks in about 12 seconds and can give you 8 more seconds. Settings last until monitoring stops.")
            },
            confirmButton = {
                Button(enabled = reading.tracking, onClick = { send(CalibrationCommand.START) }) {
                    Text(if (reading.tracking) "Start calibration" else "Waiting for eyes")
                }
            },
            dismissButton = {
                if (calibration.calibrated) {
                    TextButton(onClick = { send(CalibrationCommand.RESET) }) { Text("Reset to default") }
                } else TextButton(onClick = { confirm = false }) { Text("Cancel") }
            },
        )
    }
    Column(Modifier.fillMaxWidth().padding(top = 8.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            val label = when {
                calibration.active && !reading.tracking -> "Face the camera"
                calibration.active -> "${calibration.clearBlinks.coerceAtMost(3)} of 3 clear blinks"
                calibration.failed && calibration.calibrated -> "Previous calibration active"
                calibration.failed -> "Using default settings"
                calibration.calibrated -> "Personalised for this session"
                else -> "Blink calibration"
            }
            Text(label, Modifier.weight(1f), color = ink, fontSize = 14.sp, fontWeight = FontWeight.Medium)
            if (calibration.active) {
                val prefix = if (calibration.extraTime) "Extra " else ""
                Text("$prefix${calibration.secondsLeft}s", color = pine, fontWeight = FontWeight.Bold)
                TextButton(onClick = { send(CalibrationCommand.CANCEL) }) { Text("Cancel") }
            } else {
                TextButton(onClick = { confirm = true }, enabled = reading.tracking || calibration.calibrated) {
                    Text(when {
                        calibration.failed -> "Try again"
                        calibration.calibrated -> "Recalibrate"
                        else -> "Calibrate"
                    })
                }
            }
        }
        if (calibration.active) {
            LinearProgressIndicator(progress = { calibration.clearBlinks.coerceAtMost(3) / 3f },
                modifier = Modifier.fillMaxWidth(), color = pine, trackColor = Color(0xFFDDEEE5))
        }
        if (calibration.active || calibration.failed) {
            val tip = when (calibration.issue) {
                CalibrationIssue.TRACKING ->
                    "Keep both eyes in view. Clear tracking for ${calibration.usableSeconds} of 9 seconds."
                CalibrationIssue.SLOW_FRAMES -> "Camera frames are too far apart. Try brighter light and close busy apps."
                CalibrationIssue.REST -> "Eye opening is hard to measure. Raise the phone to eye level and look ahead."
                CalibrationIssue.NOISE -> if (calibration.failed)
                    "Readings varied during calibration. For a steadier reading, hold the phone still in even light."
                    else "Hold the phone still and look ahead between blinks."
                CalibrationIssue.INTERRUPTED -> "Camera interrupted. Restart calibration."
                CalibrationIssue.BLINKS -> if (calibration.failed)
                    "Detected ${calibration.clearBlinks} of 3 clear blinks. Try slower blinks and fully reopen both eyes."
                    else "Blink gently, then fully reopen both eyes before the next blink."
                null -> "Keep looking ahead while EyeGuard checks your readings."
            }
            Text(tip,
                Modifier.padding(top = 6.dp), color = muted, fontSize = 13.sp, lineHeight = 18.sp)
        }
    }
}

@Composable
private fun ThermalStatusIndicator(state: MonitorState) {
    val context = LocalContext.current
    val source = remember(context) { ThermalStatusSource(context) }
    var idleReading by remember { mutableStateOf<ThermalReading?>(null) }
    // While monitoring, reuse the service listener. Only observe independently for camera-off tests.
    if (!state.active && source.supported) {
        LifecycleStartEffect(source) {
            idleReading = source.current()
            source.start { idleReading = it }
            onStopOrDispose { source.close() }
        }
    }
    val reading = if (state.active) state.thermalStatusCode?.let(::thermalReading) else idleReading
    val label = when {
        !source.supported -> "Requires Android 10+"
        reading == null -> "Unavailable"
        else -> "${reading.status} · ${reading.label}"
    }
    val tint = when (reading?.status) {
        null -> muted
        0, 1 -> pine
        2 -> Color(0xFF895300)
        else -> Color(0xFFA12B23)
    }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text("Thermal status", Modifier.weight(1f), color = ink, fontWeight = FontWeight.SemiBold)
        Text(label, color = tint, fontWeight = FontWeight.SemiBold)
    }
    state.thermalPeak?.let { peak ->
        val title = if (state.active) "Session peak" else "Last session peak"
        Text("$title · $peak (${thermalReading(peak)?.label})", color = muted, fontSize = 14.sp)
    }
}

@Composable
private fun PerformancePanel(state: MonitorState) {
    val active = state.active
    var expanded by rememberSaveable { mutableStateOf(false) }
    TextButton(onClick = { expanded = !expanded }) {
        Text(if (expanded) "Hide performance test" else "Performance test")
    }
    if (!expanded) return
    val adaptive by PerformanceTest.adaptive.collectAsStateWithLifecycle()
    val summaries by PerformanceTest.summaries.collectAsStateWithLifecycle()
    Column(Modifier.fillMaxWidth().background(Color.White, RoundedCornerShape(22.dp)).padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)) {
        ThermalStatusIndicator(state)
        HorizontalDivider()
        BatteryComparison()
        HorizontalDivider()
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Adaptive processing", Modifier.weight(1f), color = ink, fontWeight = FontWeight.SemiBold)
            Switch(checked = adaptive, enabled = !active,
                onCheckedChange = { PerformanceTest.adaptive.value = it })
        }
        Text(if (active) "Session speed and memory results appear when monitoring stops."
            else "For a separate speed comparison, run one monitoring session with adaptive processing off and another with it on.",
            color = muted, fontSize = 14.sp)
        for (mode in listOf(false, true)) {
            val summary = summaries[mode] ?: continue
            HorizontalDivider()
            Text(if (mode) "Adaptive" else "Full speed", color = pine, fontWeight = FontWeight.SemiBold)
            Text(summary, color = ink, fontSize = 14.sp, lineHeight = 21.sp)
        }
        if (summaries.isNotEmpty())
            Text("Battery use includes the entire phone. Short tests can show zero change.",
                color = muted, fontSize = 13.sp)
    }
}

@Composable
private fun DistanceGauge(distance: Distance) {
    val cm = (distance as? Distance.Estimate)?.cm
    val caption = when (distance) {
        Distance.Waiting -> "Estimate from the front camera"
        Distance.Unsupported -> "Lens details unavailable"
        Distance.Align -> "Look straight at the camera"
        Distance.Measuring -> "Hold steady for a moment"
        is Distance.Estimate -> "Eye to camera · 0–150 cm"
    }
    Column(Modifier.fillMaxWidth().background(Color.White, RoundedCornerShape(22.dp))
        .padding(horizontal = 18.dp, vertical = 14.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("Viewing distance", Modifier.weight(1f), color = ink, fontSize = 16.sp,
                fontWeight = FontWeight.SemiBold)
            Text(if (cm == null) "— cm" else "≈ $cm cm", color = pine, fontSize = 21.sp,
                fontWeight = FontWeight.SemiBold)
        }
        Canvas(Modifier.fillMaxWidth().height(26.dp)) {
            val inset = 7.dp.toPx()
            val start = Offset(inset, center.y)
            val end = Offset(size.width - inset, center.y)
            val stroke = 5.dp.toPx()
            drawLine(Color(0xFFE2EAE5), start, end, stroke, cap = StrokeCap.Round)
            for (i in 1..5) {
                drawCircle(Color(0xFFAAC2BB), 1.5.dp.toPx(), Offset(inset + (end.x - inset) * i / 6, center.y))
            }
            if (cm != null) {
                val marker = Offset(inset + (end.x - inset) * cm / 150f, center.y)
                drawLine(pine, start, marker, stroke, cap = StrokeCap.Round)
                drawCircle(pine, inset, marker)
                drawCircle(Color(0xFFCCEF9F), 4.dp.toPx(), marker)
            }
        }
        Text(caption, color = muted, fontSize = 13.sp, lineHeight = 17.sp)
    }
}

@Composable
private fun RowScope.Metric(value: String, label: String) {
    Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(value, fontSize = 26.sp, letterSpacing = (-.8).sp, color = ink, fontWeight = FontWeight.SemiBold)
        Text(label, color = muted, fontSize = 12.sp)
    }
}

@Composable
private fun DividerLine() = Box(Modifier.width(1.dp).height(38.dp).background(Color(0xFFE2EAE5)))

@Composable
private fun CameraPreview() {
    val context = LocalContext.current
    val view = remember(context) { PreviewView(context).apply {
        implementationMode = PreviewView.ImplementationMode.COMPATIBLE
        scaleType = PreviewView.ScaleType.FILL_CENTER
    } }
    AndroidView(factory = { view }, modifier = Modifier.fillMaxSize())
    LifecycleStartEffect(view) {
        MonitorService.surface.value = view.surfaceProvider
        onStopOrDispose { MonitorService.surface.compareAndSet(view.surfaceProvider, null) }
    }
}

@Composable
private fun Landscape() {
    Canvas(Modifier.fillMaxSize()) {
        val w = size.width
        val h = size.height
        drawRect(Brush.verticalGradient(listOf(Color(0xFFABDAD5), Color(0xFFFFE9BE), Color(0xFFEBA775))))
        val sun = Offset(w*.70f, h*.38f)
        drawCircle(Color(0x38FFF5D1), w*.174f, sun)
        drawCircle(Color(0xFFFFF2C6), w*.121f, sun)
        fun hill(color: Long, start: Float, a: Float, b: Float, end: Float) {
            drawPath(Path().apply {
                moveTo(0f, start*h)
                cubicTo(w*.36f, a*h, w*.62f, b*h, w, end*h)
                lineTo(w, h)
                lineTo(0f, h)
                close()
            }, Color(color))
        }
        hill(0xFF83B8A5, .52f, .18f, .90f, .43f)
        hill(0xFF519684, .70f, .83f, .28f, .59f)
        hill(0xFF29766C, .56f, .41f, .95f, .62f)
        hill(0xFF154F4A, .78f, .97f, .75f, .57f)
        for (i in 0..2) {
            val x = w*(.20f + .082f*i)
            val y = h*listOf(.25f, .19f, .28f)[i]
            drawPath(Path().apply {
                moveTo(x, y)
                quadraticTo(x+w*.018f, y, x+w*.031f, y+h*.026f)
                quadraticTo(x+w*.045f, y, x+w*.062f, y)
            }, ink, style = Stroke(1.6.dp.toPx()))
        }
    }
}
