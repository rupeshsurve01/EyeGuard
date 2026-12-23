package com.eyeguard.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.SharedPreferences
import android.content.pm.ServiceInfo
import android.hardware.camera2.CameraCharacteristics
import android.hardware.display.DisplayManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Size
import android.view.Display
import android.view.Surface
import androidx.camera.camera2.interop.Camera2CameraInfo
import androidx.camera.camera2.interop.ExperimentalCamera2Interop
import androidx.camera.core.CameraInfo
import androidx.camera.core.CameraSelector
import androidx.camera.core.CameraState
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleService
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import java.util.concurrent.Executors

data class MonitorState(
    val active: Boolean = false,
    val reading: Reading = Reading(),
    val message: String = "Ready to start",
)

class MonitorService : LifecycleService(), DisplayManager.DisplayListener {
    companion object {
        val state = MutableStateFlow(MonitorState())
        val surface = MutableStateFlow<Preview.SurfaceProvider?>(null)
        private const val STATUS = 101
        internal val banner = MutableStateFlow<Reminder?>(null)
        internal val calibrationCommands = MutableSharedFlow<CalibrationCommand>(extraBufferCapacity = 1)
        private const val STOP = "com.eyeguard.mobile.STOP"
    }

    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    private val notifications by lazy { getSystemService(NotificationManager::class.java) }
    private val store by lazy { ReminderStore(this) }
    private val reminders by lazy { SmartReminders(store.history()) }
    private var options = ReminderOptions()
    private val onSettings = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
        if (key != "sent" && key != "distanceAt") applyOptions()
    }
    private val clearBanner = Runnable { banner.value = null }
    private val displays by lazy { getSystemService(DisplayManager::class.java) }
    private val preview = Preview.Builder().build()
    private val analysis = ImageAnalysis.Builder()
        .setResolutionSelector(ResolutionSelector.Builder().setResolutionStrategy(
            ResolutionStrategy(Size(640, 480), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER)
        ).build())
        .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
        .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
        .build()
    private var provider: ProcessCameraProvider? = null
    private var running = false
    // A camera interruption can stop callbacks entirely, even without a "no face" frame.
    private val expireReading = Runnable {
        if (running) {
            val previous = state.value.reading
            state.value = MonitorState(true, previous.copy(tracking = false, perMinute = null,
                distance = Distance.Waiting), "Waiting for camera")
        }
    }
    private val screenOff = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = finishSession("Screen off · session ended")
    }
    private val analyzer = EyeAnalyzer(this, { reading, blinkSample, nearLimit, lighting ->
        main.post {
            if (running) {
                val message = when {
                    lighting == Lighting.TOO_DARK -> "Too dark · Add light"
                    !reading.tracking -> "Looking for your face"
                    lighting == Lighting.ENHANCED -> "Tracking eyes · Low light"
                    else -> "Tracking eyes"
                }
                state.value = MonitorState(true, reading, message)
                main.removeCallbacks(expireReading)
                if (reading.tracking) main.postDelayed(expireReading, 1000)
                val near = (reading.distance as? Distance.Estimate)?.cm
                    ?.takeIf { nearLimit == options.limitCm }
                val history = reminders.history
                reminders.evaluate(blinkSample, near, options, System.currentTimeMillis(), ::showReminder)
                if (history != reminders.history) store.saveHistory(reminders.history)
            }
        }
    }, { main.post { finishSession("Eye tracking failed. Try restarting the session.") } })

    override fun onCreate() {
        super.onCreate()
        notifications.createNotificationChannel(
            NotificationChannel("session", "Monitoring session", NotificationManager.IMPORTANCE_LOW))
        applyOptions()
        lifecycleScope.launch {
            calibrationCommands.collect { command ->
                if (running) worker.execute { analyzer.calibrate(command) }
            }
        }
        store.preferences.registerOnSharedPreferenceChangeListener(onSettings)
        ContextCompat.registerReceiver(this, screenOff, IntentFilter(Intent.ACTION_SCREEN_OFF),
            ContextCompat.RECEIVER_NOT_EXPORTED)
        displays.registerDisplayListener(this, main)
    }

    private fun notification(channel: String) = Notification.Builder(this, channel)
        .setSmallIcon(R.drawable.ic_eye)
        .setContentIntent(PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE))

    private fun applyOptions() {
        options = store.options()
        analyzer.reminderOptions = options
    }

    private fun showReminder(reminder: Reminder): Boolean {
        if (!ReminderNotifications.post(this, reminder).posted) return false
        banner.value = reminder
        main.removeCallbacks(clearBanner)
        main.postDelayed(clearBanner, ReminderNotifications.DURATION)
        return true
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        super.onStartCommand(intent, flags, startId)
        if (intent == null || intent.action == STOP) {
            finishSession()
            return START_NOT_STICKY
        }
        if (running) return START_NOT_STICKY
        try {
            val stop = PendingIntent.getService(this, 1, Intent(this, MonitorService::class.java)
                .setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
            val notice = notification("session").setOngoing(true)
                .setContentTitle("EyeGuard is monitoring blinks and distance")
                .setContentText("Front camera active · processing on this phone")
                .addAction(Notification.Action.Builder(null, "Stop", stop).build()).build()
            if (Build.VERSION.SDK_INT >= 30) {
                startForeground(STATUS, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA)
            } else startForeground(STATUS, notice)
            running = true
            state.value = MonitorState(true, message = "Starting front camera")
            val future = ProcessCameraProvider.getInstance(this)
            future.addListener({
                if (running) {
                    try {
                        startCamera(future.get())
                    } catch (e: Exception) {
                        finishSession("Front camera unavailable. Close other camera apps and try again.")
                    }
                }
            }, ContextCompat.getMainExecutor(this))
        } catch (e: RuntimeException) {
            finishSession("Unable to start. Check camera access and try again.")
        }
        return START_NOT_STICKY
    }

    @androidx.annotation.OptIn(ExperimentalCamera2Interop::class)
    private fun cameraLens(info: CameraInfo): CameraLens? {
        // A variable lens or missing characteristics should only disable distance.
        return try {
            val camera = Camera2CameraInfo.from(info)
            val focal = camera.getCameraCharacteristic(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS)
                ?.singleOrNull() ?: return null
            val size = camera.getCameraCharacteristic(CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE)
                ?: return null
            val pixels = camera.getCameraCharacteristic(CameraCharacteristics.SENSOR_INFO_PIXEL_ARRAY_SIZE)
                ?: return null
            val active = camera.getCameraCharacteristic(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE)
                ?: return null
            CameraLens(focal, size.width, size.height, pixels.width, pixels.height, active.width(), active.height())
        } catch (_: RuntimeException) {
            null
        }
    }

    private fun startCamera(cameras: ProcessCameraProvider) {
        provider = cameras
        val lens = CameraSelector.DEFAULT_FRONT_CAMERA
        require(cameras.hasCamera(lens))
        onDisplayChanged(Display.DEFAULT_DISPLAY)
        val camera = cameras.bindToLifecycle(this, lens, analysis)
        analyzer.lens = cameraLens(camera.cameraInfo)
        analysis.setAnalyzer(worker, analyzer)
        camera.cameraInfo.cameraState.observe(this) { status ->
            if (running && status.error != null) {
                finishSession("Camera interrupted. Start again when it is available.")
            }
        }
        // Release the preview on app switch. Only analysis stays bound to the service.
        lifecycleScope.launch {
            surface.collect { target ->
                if (!running) return@collect
                analyzer.previewVisible = target != null
                if (target == null) {
                    worker.execute { analyzer.calibrate(CalibrationCommand.CANCEL) }
                    cameras.unbind(preview)
                    preview.setSurfaceProvider(null)
                } else {
                    try {
                        preview.setSurfaceProvider(target)
                        cameras.bindToLifecycle(this@MonitorService, lens, preview)
                    } catch (e: Exception) {
                        finishSession("Unable to show the front camera preview.")
                    }
                }
            }
        }
    }

    override fun onDisplayAdded(displayId: Int) = Unit
    override fun onDisplayRemoved(displayId: Int) = Unit
    override fun onDisplayChanged(displayId: Int) {
        if (displayId != Display.DEFAULT_DISPLAY || !running) return
        val rotation = displays.getDisplay(displayId)?.rotation ?: Surface.ROTATION_0
        analysis.targetRotation = rotation
        preview.targetRotation = rotation
    }

    private fun finishSession(message: String = "Session complete") {
        running = false
        state.value = state.value.copy(active = false, message = message)
        stopSelf()
    }

    override fun onDestroy() {
        store.preferences.unregisterOnSharedPreferenceChangeListener(onSettings)
        main.removeCallbacks(clearBanner)
        banner.value = null
        main.removeCallbacks(expireReading)
        if (running) state.value = state.value.copy(active = false, message = "Session complete")
        running = false
        unregisterReceiver(screenOff)
        displays.unregisterDisplayListener(this)
        analysis.clearAnalyzer()
        provider?.unbind(analysis, preview)
        preview.setSurfaceProvider(null)
        worker.execute { analyzer.close() }
        worker.shutdown()
        notifications.cancel(ReminderNotifications.ALERT)
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }
}
