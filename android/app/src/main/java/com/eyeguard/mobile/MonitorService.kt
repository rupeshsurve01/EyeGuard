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
import android.os.SystemClock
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
import androidx.lifecycle.LiveData
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import java.util.concurrent.Executors

data class MonitorState(
    val active: Boolean = false,
    val reading: Reading = Reading(),
    val message: String = "Ready to start",
    val paused: Boolean = false,
    val thermalPaused: Boolean = false,
    val thermalLimited: Boolean = false,
    val thermalStatusCode: Int? = null,
    val thermalRecoveryAtMs: Long? = null,
    val userPaused: Boolean = false,
)

class MonitorService : LifecycleService(), DisplayManager.DisplayListener {
    companion object {
        val state = MutableStateFlow(MonitorState())
        val surface = MutableStateFlow<Preview.SurfaceProvider?>(null)
        private const val STATUS = 101
        internal val banner = MutableStateFlow<Reminder?>(null)
        internal val reminderProgress = MutableStateFlow<ReminderProgress?>(null)
        internal val calibrationCommands = MutableSharedFlow<CalibrationCommand>(extraBufferCapacity = 1)
        private const val STOP = "com.eyeguard.mobile.STOP"
    }

    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    private val thermal = ThermalGuard()
    private var statusCode: Int? = null
    private val thermalStatus by lazy { ThermalStatusSource(this) }
    private val thermalCheck = Runnable { updateScreen() }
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
    private val session = BlinkSession()
    private val daily = DailyAccumulator()
    private var capture = Capture.STOPPED
    private var automatic = false
    private var userPaused = false
    private var cameraState: LiveData<CameraState>? = null
    @Volatile private var analyzer: EyeAnalyzer? = null

    private val expireReading = Runnable {
        if (capture == Capture.ACTIVE) {
            val previous = state.value.reading
            reminderProgress.value = null
            state.value = state.value.copy(reading = previous.copy(tracking = false, perMinute = null,
                distance = Distance.Waiting), message = "Waiting for camera")
        }
    }

    private val unlockWatch: UnlockWatch = UnlockWatch(
        post = { task, delay -> main.postDelayed(task, delay) },
        remove = { main.removeCallbacks(it) },
        check = {
            if (capture == Capture.PAUSED) updateScreen()
            capture
        },
    )
    private val screenEvents = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.action) {
                Intent.ACTION_SCREEN_OFF -> updateScreen(screenOff = true)
                Intent.ACTION_USER_PRESENT, Intent.ACTION_SCREEN_ON -> unlockWatch.wake()
            }
        }
    }

    private fun newAnalyzer(): EyeAnalyzer {
        lateinit var owner: EyeAnalyzer
        owner = EyeAnalyzer(this, session, daily, { reading, blinkSample, proximity, lighting ->
            main.post {
                // A result can arrive after a lock, or even after a subsequent unlock.
                if (analyzer !== owner) return@post
                val message = when {
                    lighting == Lighting.TOO_DARK -> "Too dark · Add light"
                    !reading.tracking -> "Looking for your face"
                    lighting == Lighting.ENHANCED -> "Tracking eyes · Low light"
                    else -> "Tracking eyes"
                }
                state.value = MonitorState(true, reading, message,
                    thermalLimited = thermal.mode == ThermalMode.LIMITED, thermalStatusCode = statusCode)
                main.removeCallbacks(expireReading)
                if (reading.tracking) main.postDelayed(expireReading, 1000)
                // The displayed number is rounded and can be held through a blink.
                val near = proximity.dueCm(options.limitCm)
                val history = reminders.history
                val now = System.currentTimeMillis()
                reminders.evaluate(blinkSample, near, options, now, ::showReminder)
                reminderProgress.value = if (reminderProgress.subscriptionCount.value > 0)
                    reminders.progress(blinkSample, proximity, now) else null
                if (history != reminders.history) store.saveHistory(reminders.history)
            }
        }, { main.post {
            if (analyzer === owner) finishSession("Eye tracking failed. Try restarting the session.")
        } })
        owner.reminderOptions = options
        owner.thermalLimited = thermal.mode == ThermalMode.LIMITED
        return owner
    }

    override fun onCreate() {
        super.onCreate()
        notifications.createNotificationChannel(
            NotificationChannel("session", "Monitoring session", NotificationManager.IMPORTANCE_LOW))
        applyOptions()
        lifecycleScope.launch {
            calibrationCommands.collect { command ->
                analyzer?.let { current -> worker.execute { current.calibrate(command) } }
            }
        }
        store.preferences.registerOnSharedPreferenceChangeListener(onSettings)
        lifecycleScope.launch {
            surface.collect { target -> if (cameraState != null) attachPreview(target) }
        }
        ContextCompat.registerReceiver(this, screenEvents, IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_USER_PRESENT)
        }, ContextCompat.RECEIVER_NOT_EXPORTED)
        displays.registerDisplayListener(this, main)
        thermalStatus.start { sample ->
            if (capture != Capture.STOPPED) updateScreen(thermalSample = sample)
        }
    }

    private fun notification(channel: String) = Notification.Builder(this, channel)
        .setSmallIcon(R.drawable.ic_eye)
        .setContentIntent(PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE))

    private fun applyOptions() {
        options = store.options()
        analyzer?.reminderOptions = options
    }

    private fun showReminder(reminder: Reminder): Boolean {
        if (!ReminderNotifications.post(this, reminder).posted) return false
        banner.value = reminder
        main.removeCallbacks(clearBanner)
        main.postDelayed(clearBanner, ReminderNotifications.DURATION)
        return true
    }

    private fun statusNotice(): Notification {
        val toggle = PendingIntent.getService(this, 3, Intent(this, MonitorService::class.java)
            .setAction(if (userPaused) RESUME_SESSION else PAUSE_SESSION), PendingIntent.FLAG_IMMUTABLE)
        val stop = PendingIntent.getService(this, 1, Intent(this, MonitorService::class.java)
            .setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
        val paused = capture == Capture.PAUSED
        return notification("session").setOngoing(true).setOnlyAlertOnce(true)
            .setContentTitle(if (paused) "EyeGuard paused" else "EyeGuard is monitoring blinks and distance")
            .setContentText(when {
                userPaused -> "Camera off · Tap Resume to continue"
                paused && thermal.mode == ThermalMode.PAUSED && thermal.recoveryAt != null ->
                    "Cooling down · Waiting to resume automatically"
                paused && thermal.mode == ThermalMode.PAUSED -> "Camera off · Cooling down"
                paused -> "Camera off · Resumes when you unlock"
                thermal.mode == ThermalMode.LIMITED -> "Reduced processing · Thermal protection"
                automatic -> "Front camera active · Pauses on lock"
                else -> "Front camera active · Processing on this phone"
            })
            .addAction(Notification.Action.Builder(null, if (userPaused) "Resume" else "Pause", toggle).build())
            .addAction(Notification.Action.Builder(null, "Stop", stop).build()).build()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        super.onStartCommand(intent, flags, startId)
        if (intent == null || intent.action == STOP) {
            if (intent?.action == STOP) automaticMonitoring = false
            finishSession()
            return START_NOT_STICKY
        }
        if (intent.action == PAUSE_SESSION || intent.action == RESUME_SESSION) {
            // A stale control must never create a new camera session.
            if (capture == Capture.STOPPED) stopSelf()
            else {
                userPaused = intent.action == PAUSE_SESSION
                pauseRequested = userPaused
                updateScreen()
            }
            return START_NOT_STICKY
        }
        if (intent.action == RESUME_AUTO && !automaticMonitoring) {
            if (capture == Capture.STOPPED) stopSelf()
            return START_NOT_STICKY
        }
        if (!canMonitor()) {
            finishSession("Allow camera access and notifications to start.")
            return START_NOT_STICKY
        }
        val enable = intent.action == ENABLE_AUTO || automaticMonitoring
        if (capture != Capture.STOPPED) {
            if (enable && !automatic) {
                automatic = true
                automaticMonitoring = true
                refreshNotice()
            }
            if (capture == Capture.PAUSED) updateScreen()
            return START_NOT_STICKY
        }
        try {
            automatic = enable
            userPaused = false
            capture = captureState(Capture.ACTIVE, automatic)
            if (capture == Capture.STOPPED) {
                finishSession("Unlock your phone to start.")
                return START_NOT_STICKY
            }
            refreshThermal(thermalStatus.current())
            capture = allowedCapture(capture, thermal.mode, userPaused = false)
            val notice = statusNotice()
            if (Build.VERSION.SDK_INT >= 30) {
                startForeground(STATUS, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA)
            } else startForeground(STATUS, notice)
            pauseRequested = false
            if (automatic) automaticMonitoring = true
            state.value = MonitorState(true, message = "Starting front camera")
            if (capture == Capture.ACTIVE) connectCamera() else pauseCamera()
        } catch (e: RuntimeException) {
            finishSession("Unable to start. Check camera access and try again.")
        }
        return START_NOT_STICKY
    }

    private fun refreshNotice() {
        try {
            notifications.notify(STATUS, statusNotice())
        } catch (_: SecurityException) {
            finishSession("Allow session notifications to continue.")
        }
    }

    private fun refreshThermal(sample: ThermalReading?) {
        val now = SystemClock.elapsedRealtime()
        statusCode = sample?.status
        if (sample != null) thermal.update(sample.level, now) else thermal.resetRecovery()
        analyzer?.thermalLimited = thermal.mode == ThermalMode.LIMITED
        main.removeCallbacks(thermalCheck)
        if (capture != Capture.STOPPED && !userPaused && thermalStatus.supported) {
            // Recheck after a recovery deadline even if there is no new
            // thermal callback. Poll as a fallback for missed callbacks.
            val untilRecovery = thermal.recoveryAt?.minus(now)
            val delay = if (untilRecovery != null && untilRecovery > 0)
                minOf(10_000L, untilRecovery) else 10_000L
            main.postDelayed(thermalCheck, delay)
        }
    }

    private fun updateScreen(
        screenOff: Boolean = false,
        thermalSample: ThermalReading? = thermalStatus.current(),
    ) {
        if (capture == Capture.STOPPED) return
        // Manual sessions may pause for heat even when automatic is disabled.
        // An explicit stop/disabled automatic session must still end.
        if (capture == Capture.PAUSED && automatic && !automaticMonitoring) {
            finishSession()
            return
        }
        val previousThermal = thermal.mode
        val previousDeadline = thermal.recoveryAt
        refreshThermal(thermalSample)
        val next = allowedCapture(captureState(capture, automatic, screenOff), thermal.mode, userPaused)
        if (next == Capture.STOPPED || !canMonitor()) {
            finishSession("Session ended")
            return
        }
        if (capture == next) {
            val recoveryChanged = thermal.mode == ThermalMode.PAUSED &&
                (previousDeadline != thermal.recoveryAt || state.value.thermalStatusCode != statusCode)
            if (previousThermal != thermal.mode || state.value.userPaused != userPaused || recoveryChanged) {
                if (capture == Capture.PAUSED) publishPausedState()
                else state.value = state.value.copy(
                    thermalLimited = thermal.mode == ThermalMode.LIMITED, thermalStatusCode = statusCode)
                refreshNotice()
            }
            return
        }
        capture = next
        try {
            if (next == Capture.PAUSED) pauseCamera() else connectCamera()
        } catch (e: RuntimeException) {
            finishSession("Camera unavailable. Close other camera apps and try again.")
        }
        if (capture != Capture.STOPPED) refreshNotice()
    }

    private fun pauseCamera() {
        releaseCamera()
        publishPausedState()
    }

    private fun publishPausedState() {
        if (userPaused || thermal.mode == ThermalMode.PAUSED) unlockWatch.stop()
        else unlockWatch.paused()
        val reading = state.value.reading
        val cooling = thermal.mode == ThermalMode.PAUSED
        val message = when {
            userPaused -> "Monitoring paused"
            cooling -> "Paused to cool down"
            else -> "Paused until unlock"
        }
        state.value = MonitorState(true, reading.copy(tracking = false, perMinute = null,
            distance = Distance.Waiting, minuteWaitSeconds = 60,
            calibration = CalibrationState(calibrated = reading.calibration.calibrated)),
            message, paused = true, userPaused = userPaused,
            thermalStatusCode = statusCode, thermalRecoveryAtMs = if (cooling) thermal.recoveryAt else null,
            thermalPaused = cooling, thermalLimited = thermal.mode == ThermalMode.LIMITED)
    }

    private fun connectCamera() {
        unlockWatch.stop()
        val owner = newAnalyzer()
        analyzer = owner
        state.value = state.value.copy(paused = false, message = "Starting front camera",
            thermalStatusCode = statusCode, thermalRecoveryAtMs = null,
            userPaused = false, thermalPaused = false, thermalLimited = thermal.mode == ThermalMode.LIMITED)
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            if (analyzer !== owner) return@addListener
            try {
                updateScreen()
                if (analyzer === owner) startCamera(future.get(), owner)
            } catch (e: Exception) {
                finishSession("Front camera unavailable. Close other camera apps and try again.")
            }
        }, ContextCompat.getMainExecutor(this))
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

    private fun startCamera(cameras: ProcessCameraProvider, owner: EyeAnalyzer) {
        provider = cameras
        val lens = CameraSelector.DEFAULT_FRONT_CAMERA
        require(cameras.hasCamera(lens))
        onDisplayChanged(Display.DEFAULT_DISPLAY)
        val camera = cameras.bindToLifecycle(this, lens, analysis)
        owner.lens = cameraLens(camera.cameraInfo)
        analysis.setAnalyzer(worker) { image ->
            if (analyzer === owner) owner.analyze(image) else image.close()
        }
        cameraState = camera.cameraInfo.cameraState
        cameraState?.observe(this) { status ->
            if (analyzer === owner && status.error != null) {
                updateScreen()
                if (analyzer === owner) finishSession("Camera interrupted. Start again when it is available.")
            }
        }
        if (analyzer === owner) attachPreview(surface.value)
    }

    private fun attachPreview(target: Preview.SurfaceProvider?) {
        val owner = analyzer ?: return
        val cameras = provider ?: return
        owner.previewVisible = target != null
        if (target == null) {
            worker.execute { owner.calibrate(CalibrationCommand.CANCEL) }
            cameras.unbind(preview)
            preview.setSurfaceProvider(null)
        } else {
            try {
                preview.setSurfaceProvider(target)
                cameras.bindToLifecycle(this, CameraSelector.DEFAULT_FRONT_CAMERA, preview)
            } catch (e: Exception) {
                finishSession("Unable to show the front camera preview.")
            }
        }
    }

    private fun releaseCamera() {
        val old = analyzer
        analyzer = null
        main.removeCallbacks(expireReading)
        main.removeCallbacks(clearBanner)
        banner.value = null
        reminderProgress.value = null
        notifications.cancel(ReminderNotifications.ALERT)
        cameraState?.removeObservers(this)
        cameraState = null
        analysis.clearAnalyzer()
        provider?.unbind(analysis, preview)
        preview.setSurfaceProvider(null)
        provider = null
        // Serialise the statistics flush and pose reset ahead of the next frame.
        if (old != null) worker.execute { old.close() }
    }

    override fun onDisplayAdded(displayId: Int) = Unit
    override fun onDisplayRemoved(displayId: Int) = Unit
    override fun onDisplayChanged(displayId: Int) {
        if (displayId != Display.DEFAULT_DISPLAY) return
        if (capture == Capture.PAUSED) {
            if (displays.getDisplay(displayId)?.state == Display.STATE_ON) unlockWatch.wake()
            return
        }
        if (capture != Capture.ACTIVE) return
        val rotation = displays.getDisplay(displayId)?.rotation ?: Surface.ROTATION_0
        analysis.targetRotation = rotation
        preview.targetRotation = rotation
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        if (!automatic) finishSession()
        super.onTaskRemoved(rootIntent)
    }

    private fun finishSession(message: String = "Session complete") {
        unlockWatch.stop()
        main.removeCallbacks(thermalCheck)
        capture = Capture.STOPPED
        releaseCamera()
        state.value = state.value.copy(active = false, paused = false, message = message,
            thermalStatusCode = null, thermalRecoveryAtMs = null,
            userPaused = false, thermalPaused = false, thermalLimited = false)
        stopSelf()
    }

    override fun onDestroy() {
        store.preferences.unregisterOnSharedPreferenceChangeListener(onSettings)
        unlockWatch.stop()
        unregisterReceiver(screenEvents)
        displays.unregisterDisplayListener(this)
        thermalStatus.close()
        main.removeCallbacks(thermalCheck)
        if (capture != Capture.STOPPED) {
            capture = Capture.STOPPED
            releaseCamera()
            state.value = state.value.copy(active = false, paused = false, message = "Session complete",
                thermalStatusCode = null, thermalRecoveryAtMs = null,
                userPaused = false, thermalPaused = false, thermalLimited = false)
        }
        worker.shutdown()
        stopForeground(STOP_FOREGROUND_REMOVE)
        if (automatic && automaticMonitoring) offerResume(this)
        super.onDestroy()
    }
}
