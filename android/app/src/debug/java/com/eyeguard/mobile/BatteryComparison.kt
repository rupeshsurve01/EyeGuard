package com.eyeguard.mobile

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.SharedPreferences
import android.os.Debug
import android.os.Process
import android.os.SystemClock
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

private fun SharedPreferences.readRun(key: String): TrialResult? {
    fun metric(name: String) = getFloat(key + name, Float.NaN).takeIf { it.isFinite() }
    return TrialResult(getString(key, null) ?: return null, metric("charge"), metric("points"), metric("rise"))
}

// Independent of the activity so switching apps or rotating the phone keeps the same trial.
private class TrialRunner(private val prefs: SharedPreferences) {
    var off by mutableStateOf(prefs.readRun("off"))
        private set
    var on by mutableStateOf(prefs.readRun("on"))
        private set
    var current by mutableStateOf<BatteryTrial?>(null)
        private set
    var message by mutableStateOf<String?>(null)
        private set
    private var job: Job? = null

    init {
        if (prefs.contains("running")) {
            message = "Android closed the test. Repeat the interrupted run."
            prefs.edit { remove("running") }
        }
    }

    private fun snapshot(app: Context) = TrialReading(
        SystemClock.elapsedRealtime(), battery(app), Process.getElapsedCpuTime(),
        PerformanceTest.completedChecks.get(), MonitorService.state.value.reading.seconds,
    )

    fun start(app: Context, monitoring: Boolean) {
        if (current != null) return
        val state = MonitorService.state.value
        val start = snapshot(app)
        message = testModeIssue(monitoring, state, PerformanceTest.adaptive.value)
            ?: batteryIssue(start.battery)
            ?: if (monitoring && !state.reading.tracking) "Wait for eye tracking before starting." else null
        if (message != null) return
        val trial = BatteryTrial(monitoring, start)
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                if (current !== trial) return
                cancel(if (intent.action == Intent.ACTION_SCREEN_OFF) "Screen turned off. Repeat this run."
                    else "Power connected. Repeat this run unplugged.")
            }
        }
        ContextCompat.registerReceiver(app, receiver, IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_POWER_CONNECTED)
        }, ContextCompat.RECEIVER_NOT_EXPORTED)
        current = trial
        prefs.edit { putBoolean("running", true) }
        job = CoroutineScope(Dispatchers.Main.immediate).launch {
            val observer = launch {
                val error = combine(MonitorService.state, PerformanceTest.adaptive) { live, adaptive ->
                    testModeIssue(monitoring, live, adaptive)
                }.filterNotNull().first()
                this@TrialRunner.cancel(error)
            }
            try {
                while (true) {
                    val left = start.time + TRIAL_MS - SystemClock.elapsedRealtime()
                    if (left <= 0) break
                    delay(minOf(30_000L, left))
                    val sample = battery(app)
                    val error = batteryIssue(sample)
                    if (error != null) {
                        message = error
                        return@launch
                    }
                    trial.observe(sample)
                }
                val end = snapshot(app)
                message = testModeIssue(monitoring, MonitorService.state.value, PerformanceTest.adaptive.value)
                    ?: trial.issue(end)
                if (message == null) save(monitoring, trial.result(end, Debug.getPss().toInt()))
            } finally {
                observer.cancel()
                app.unregisterReceiver(receiver)
                prefs.edit { remove("running") }
                current = null
                job = null
            }
        }
    }

    fun cancel(reason: String = "Run cancelled.") {
        message = reason
        job?.cancel()
    }

    private fun save(monitoring: Boolean, result: TrialResult) {
        val key = if (monitoring) "on" else "off"
        prefs.edit {
            putString(key, result.detail)
            putFloat(key + "charge", result.chargePerHalfHour ?: Float.NaN)
            putFloat(key + "points", result.pointsPerHalfHour ?: Float.NaN)
            putFloat(key + "rise", result.temperatureRise ?: Float.NaN)
        }
        if (monitoring) on = result else off = result
        message = if (monitoring) "Run saved. You can stop monitoring now." else "Run saved."
    }

    fun clear() {
        if (current != null) return
        prefs.edit { clear() }
        off = null
        on = null
        message = null
    }
}

private var runner: TrialRunner? = null

@Composable
internal fun BatteryComparison() {
    val app = LocalContext.current.applicationContext
    val test = remember {
        runner ?: TrialRunner(app.getSharedPreferences("battery-trials-v1", Context.MODE_PRIVATE))
            .also { runner = it }
    }
    val state by MonitorService.state.collectAsStateWithLifecycle()
    val adaptive by PerformanceTest.adaptive.collectAsStateWithLifecycle()
    val trial = test.current
    val off = test.off
    val on = test.on
    Text("Battery comparison", color = ink, fontWeight = FontWeight.SemiBold)
    if (trial != null) {
        val end = trial.start.time + TRIAL_MS
        var left by remember(trial) { mutableStateOf((end - SystemClock.elapsedRealtime()).coerceAtLeast(0)) }
        LaunchedEffect(trial) {
            while (left > 0) {
                delay(1000)
                left = (end - SystemClock.elapsedRealtime()).coerceAtLeast(0)
            }
        }
        val seconds = (left + 999) / 1000
        val mode = if (trial.monitoring) "Monitoring on" else "Monitoring off"
        Text("$mode · ${seconds / 60}:${(seconds % 60).toString().padStart(2, '0')} left", color = pine)
        Text("Keep the screen on and unplugged. Return in 30 minutes before changing monitoring.",
            color = muted, fontSize = 14.sp)
        TextButton(onClick = { test.cancel() }) { Text("Cancel run") }
        return
    }
    test.message?.let { Text(it, color = pine) }
    if (off != null && on != null) {
        Text("Estimated difference · on minus off", color = pine, fontWeight = FontWeight.SemiBold)
        Text(comparisonText(off, on), color = ink)
        Text("Both runs measure the whole phone. Other activity can affect the difference.",
            color = muted, fontSize = 14.sp)
    } else {
        Text("Two 30-minute runs. Unplug, keep brightness fixed and repeat the same activity. Let the phone cool between runs.",
            color = muted, fontSize = 14.sp)
        val hint = when {
            state.userPaused -> "Resume or stop monitoring before a test."
            state.thermalPaused -> "Let the phone cool before a test."
            state.paused -> "Wait for monitoring to resume."
            state.active && state.reading.calibration.active -> "Finish calibration before starting."
            state.active && on != null -> "Stop monitoring above to test with the camera off."
            !state.active && off != null -> "Start monitoring above for the second run."
            state.active && !adaptive -> "Stop monitoring and enable adaptive processing below."
            state.active && !state.reading.tracking -> "Wait for eye tracking."
            else -> null
        }
        if (hint != null) Text(hint, color = pine)
        else {
            val active = state.active
            Button(onClick = { test.start(app, active) }) {
                Text(if (active) "Start 30 min · Monitoring on" else "Start 30 min · Monitoring off")
            }
        }
    }
    if (off != null || on != null) {
        for ((label, result) in listOf("Monitoring off" to off, "Monitoring on" to on)) {
            if (result == null) continue
            Text(label, color = pine, fontWeight = FontWeight.SemiBold)
            Text(result.detail, color = ink, fontSize = 14.sp, lineHeight = 21.sp)
        }
        TextButton(onClick = test::clear) { Text("Clear comparison") }
    }
}
