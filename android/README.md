# EyeGuard for Android

This native Kotlin prototype runs independently of the desktop app. Open the
`android` folder in Android Studio, keeping the rest of the repository in place.
The build checks and stages `../shared/models/face_landmarker.task` independently
of the desktop build. The phone uses MediaPipe Tasks Vision 0.10.32 and CameraX, without a web
server, JavaScript runtime or remote model download.

## Build and run

Use a recent Android Studio with Android SDK Platform 36.1, Build Tools 36.0.0
and JDK 17 or later. The Gradle wrapper downloads dependencies on the first build.
Select a phone with Android 8 or later and a front camera, then run the app.
Alternatively use PowerShell from this folder with ANDROID_HOME configured.

```powershell
.\gradlew.bat :app:testDebugUnitTest :app:assembleDebug
```

The test APK is at `app/build/outputs/apk/debug/app-debug.apk`. It is debug
signed. See the [release guide](../docs/releases.md) for Android signing and
distribution. Validate camera behaviour on real devices before release.

## Try a session

1. Leave **Automatic monitoring** off and tap **Start monitoring**.
   Allow camera access and notifications so the active
   session and its Stop control are visible. There is no microphone permission.
2. Face the camera. Check that tracking starts and count ten natural blinks
   manually. Compare the total, then try a wink and a long closure separately.
3. Cover the camera. Tracked time should pause. After a gap over five seconds
   **Last minute** starts fresh. The five-minute reminder window pauses
   during gaps up to 30 seconds. Neither timer counts time away.
4. Switch to a reading app. Look for the ongoing notification. Return after
   a minute and check that tracked time advanced. Try rotating the phone.
5. Tap **Stop** in the notification. Check that the camera indicator disappears.
   Repeat using the in-app button and then by switching off the screen.

## Automatic monitoring

Turn on **Automatic monitoring** once on the home screen. This starts
monitoring immediately after camera and notification permissions are granted.
The default is off. Use **Stop** in the notification, **Stop monitoring** in
the app or the switch to end the session and turn off automatic monitoring.

- The camera foreground service stays visible through a session notification.
  Switching apps or removing EyeGuard from Recents keeps automatic mode active.
  In manual mode removing the task or turning off the screen ends the session.
- On screen off the service unbinds CameraX, closes the detector and flushes
  pending statistics. It releases the camera while the phone is locked.
  Screen wake, display-on and user-present events trigger a check of power
  and lock state. Only an interactive, unlocked phone can resume capture.
  If the lock screen is still clearing, the service checks again with
  increasing delays up to two seconds. A five-second fallback using the
  main thread's uptime clock covers missed wake events without waking a
  sleeping phone. Returning to the app also rechecks a paused session.
- Unlocking starts a fresh camera analysis stream for the same session.
  The blink total, tracked time and accepted calibration survive. A pending
  blink, unfinished calibration, rolling rates and proximity timer reset.
  The shared reminder cooldown still applies.
- After a reboot, tap **Resume automatic monitoring** in the notification
  to restart the service without opening the app. Android restricts camera
  service launches from boot broadcasts. The receiver only posts a notification.
  If Android terminates the service or the app is force-stopped, reopening
  EyeGuard may be necessary. The app checks the saved setting on launch.

### Check on a phone

1. Enable automatic monitoring. Switch to a reading app and lock the phone.
   Check that the camera indicator clears and the notification says paused.
2. Wake the lock screen and wait ten seconds without unlocking. The camera
   should stay off. Unlock directly to the reading app. Check that the camera
   indicator returns and the session notification changes from paused to
   monitoring. Repeat with a quick unlock and with EyeGuard in front.
3. Repeat with EyeGuard removed from Recents. Verify that the blink total is
   retained and tracked time excludes the locked interval.
4. Restart the phone with automatic monitoring enabled. Confirm that the
   camera stays off until the resume notification is tapped.
5. Tap **Stop** in the notification while paused. Unlock, lock and unlock again.
   The camera should stay off. Check that the switch is now off.

## What the numbers mean

The detector compares both eye closure scores with perpendicular eyelid gaps
from 12 landmarks. A blink needs a closure and a reopening. Android shares
the model and geometry with the desktop version. The Android detector has
its own optional calibration, low-light filter and head-angle compensation.

The app reports detected blinks, blinks in the last 60 tracked seconds and
total tracked time. Tracking requires consecutive usable frames within 250 ms.
Video is neither saved nor uploaded. Starting a session resets the live display.
Daily totals carry over between sessions. No account is needed.

## Quick blinks and head movement

The detector keeps up to 550 ms of eye measurements in memory. For a quick
blink it checks that both eyelids narrow and both scores rise compared with
the frames on either side. A score peak can lead or lag the smallest gap by
one frame (up to 45 ms). When frames arrive less often, weaker evidence
needs a sharp onset, a steady head and recovery in both eyes. A second blink
inside the usual 200 ms cooldown requires a fresh dip and reopening at least
120 ms after the previous count. Tracking loss clears unfinished movements.

EyeGuard reuses the face orientation from the same MediaPipe result as the
distance gauge. A change of about 6 degrees from the starting angle or more
than 3.4 degrees in a single step clears the old eye reference. Three steady
frames can establish a narrower resting opening when the head is raised.
This leaves the session total and personal calibration intact.

To check on a phone, keep the phone still and compare the change in the
counter with ten quick blinks facing forward. Repeat after lifting your chin
slightly and holding that angle. Then try nodding without blinking, a wink,
and several pairs of blinks with a visible reopening between each pair.
Record missed and extra counts separately. A blink that happens entirely
between processed frames may still be missed.

## Automatic low-light correction

The front camera preview stays unfiltered. On the analysis stream, EyeGuard
samples a 32 × 24 patch at most once every 350 ms, after frame scheduling.
The patch follows the outer eye corners and returns to the centre after
one second without a face. Its median brightness reduces the influence of
bright backgrounds. A change in rotation or frame size resets the meter.

- **Tracking eyes** means the tracker is using the original image.
- **Tracking eyes · Low light** means EyeGuard is applying a gamma curve
  before the same MediaPipe call. The curve lifts dim midtones towards
  85 on a 0–255 scale, with gain capped at 2.4. Below a smoothed level of
  60 it also averages similar neighbouring pixels near the eyes. Only
  pixels from the current frame are used so fast blinks stay distinct.
- **Too dark · Add light** appears when the sampled median falls below
  13. Tracking pauses until the camera can see enough detail again.
  These cutoffs are tuning values and can behave differently across phones.

For a device check, compare ten manually counted blinks in normal light and
ten in dim light at the same distance. Include a few fast blinks. Try a
bright background, then cover the lens and check that tracked time stops
and the distance number clears. Restore the light and check that tracking
resumes without restarting the session.

## Personal blink calibration

1. Start monitoring and wait for **Tracking eyes**. Tap **Calibrate**
   under the preview, then **Start calibration**.
2. Hold the phone at eye level, look ahead and blink gently. Fully reopen
   your eyes between blinks. Watch the live count reach **3 of 3** and
   keep looking ahead. The 12-second exercise can extend by up to 8 seconds
   for extra samples. Keep the app open.
3. Look for **Personalised for this session**. Tap **Recalibrate** to try
   again or **Reset to default** to remove the profile. Stopping monitoring
   clears the profile automatically. Leaving the preview cancels an exercise.
   If a retry fails, **Previous calibration active** means you can continue
   using the last successful profile. **Using default settings** means no
   profile has been accepted in this session.

EyeGuard measures each eye's typical open gap, resting closure score and
change in score during blinks. A fit needs at least nine seconds of
usable tracking and three separate two-eye closures followed by reopenings.
The score and eyelid movement can peak in adjacent frames up to 120 ms
apart. Strong scores can qualify with a smaller gap change. Both eyes
must still narrow. The app uses eyelid gaps to select likely open-eye
frames for the resting score and noise check. It uses the complete sequence
to find blinks and rejects sustained closures, noisy baselines and interrupted
cycles.

If progress stalls, check the tip beneath the counter. For incomplete
tracking, keep both eyes in view. For a slow camera or unstable readings,
try steady light from the front. If the counter stays at zero with steady
tracking, try slightly slower blinks and open both eyes fully between them.
The live count is an estimate updated as the resting measurements settle.
After calibration, the additional weak-blink check requires both eyelid gaps
to narrow and both scores to rise relative to their own open-eye references.

Practice frames contribute no blinks, tracked time or distance time to the
statistics. The distance reminder timer restarts, and after a full exercise
the rolling blink windows start fresh. The countdown for **Last minute**
uses fresh tracked time and pauses if tracking is lost. **Tracked** shows
the whole session, including time before calibration. Calibration samples are discarded
after the exercise. The app never writes a calibration profile to disk.

For a quick device check, manually count ten blinks before calibration and
ten after, comparing the change in the counter for each group. During the
countdown, check that blinks and tracked time stay fixed. Test winks and
head movements separately to check for false counts.

## Daily and weekly statistics

Tap **Statistics** next to the session heading, even with the camera off.
The chart covers today and the previous six local dates. Tap a day to see
its details, a metric row to plot it, or **Show full week** to combine days.

- **Tracked time** counts the same reliable intervals as the live display.
  The chart excludes gaps when the face or camera is unavailable.
- **Blink rate** divides total detected blinks by total tracked minutes.
  It appears after one tracked minute in the selected period.
- **Avg. distance** weights estimates by measured time. Both ends of an
  interval must have a fresh reading. A held gauge value adds no time.
- **Below limit** counts measured time below the selected distance limit
  using the setting in effect at that moment. Muting reminders leaves the
  statistics active. Missing measurements show a dash.

Daily totals live in a private SQLite database on the phone. EyeGuard
keeps the blink count, tracked time, measured time, distance multiplied
by duration, and time below the limit. It saves no frames, landmarks or
individual blink timestamps. A session crossing local midnight splits time
between dates and assigns each blink to the day the eyes reopen.

The camera worker sends small batches of totals about once per tracked
second. A separate writer commits roughly every 15 seconds and when the
session ends. An abrupt process kill can lose the last unsaved batch.
Each successful write removes dates older than the seven-day window.
Sessions from versions before 0.1.2 have no stored totals to import.

To check on a phone, track for at least a minute, cover the camera briefly,
then stop. Check today's totals, start a second session and confirm that
today includes both. Stop, reopen the app, then check **Show full week**.

## Smart reminders

Tap **Reminders** in the top right, beside EyeGuard. Debug builds show the
installed version under the app name. Set the blink target (6-16
blinks/min), recovery feedback and distance limit (25–45 cm), then tap
**Save**. Changes apply to a running session. Turning off reminders leaves the
ongoing camera notification and its Stop button available.

During monitoring, open **Reminders** to see the live countdown or cooldown
for each enabled reminder. **Test blink** and **Test distance** check Android
delivery only. They bypass the automatic conditions and consume no cooldown.

- **Blink** starts with a rolling five-minute average below the chosen target
  (default 10 blinks/min). After an alert, EyeGuard checks the most recent two
  tracked minutes and compares them with the rate in that alert. Only steady
  eye tracking counts. A tracking gap over 30 seconds, a screen lock or
  starting calibration clears the reminder window. The session total can
  therefore be longer than the time counted towards the next reminder.
- **Recovery** ends follow-ups when the two-minute average reaches the target.
  EyeGuard can send one improvement message, then waits for five fresh tracked
  minutes. Turning off recovery messages still ends follow-ups.
- **Follow-ups** require the five-minute average to remain low. Wait seven
  tracked minutes after the previous alert if the recent rate improved by at
  least two blinks/min but is still below target. Otherwise wait three minutes
  if the rate is below half the target, or five minutes in other cases.
- **Distance** triggers below the selected limit (default 30 cm) for 30
  seconds, or below 20 cm for 15 seconds. The timer uses fresh, unrounded
  estimates rather than the number held on screen. Two valid readings up
  to 375 ms apart can add time even when blink tracking is too slow.
  Moving back resets the relevant timer. A gap between frames over
  750 ms or more than two seconds without a valid estimate resets both.
  Distance alerts have a 15-minute cooldown.
- **Quiet time** applies across all automatic alerts, even after a restart.
  Alerts are at least two minutes apart. Three alerts within 15 minutes start
  a 15-minute pause after the third. Distance gets priority in a tie. The app
  stores preferences and recent alert timestamps locally, separately from
  the daily statistics. A failed delivery waits 30 seconds before retrying
  that channel. The other channel can still send an eligible alert.

These defaults are adjustable product settings, not medical thresholds.
Automatic reminders are silent by default, appear in the app over the preview and
expire after 12 seconds. Android controls how system notifications appear.

1. With the camera off, tap **Reminders** and **Test blink**. Allow notifications
   if prompted. Swipe down to check the notification panel.
2. Tap **Test distance**. The panel can now keep one test per category.
   Retesting a category updates only its own sample. Neither test changes
   automatic reminder timers.
3. If only the blink test is in the panel without a banner, tap **Test blink**
   and **Blink breaks settings**. Check pop-up or floating notifications and
   importance for that category. **Viewing distance settings** controls the
   other test. Android keeps category settings across app updates.
4. To test banners individually, dismiss both samples, wait two minutes
   and try **Test blink** first with the phone unlocked. Repeat separately
   for distance. Android may reduce repetitive alerts. High importance
   allows a banner but does not guarantee that the phone showed it.

For a quick device check, set the limit to 45 cm and keep a stable reading
below it for 30 seconds. Check the distance reminder, move back and confirm
that a second alert does not arrive immediately. Restore your preferred limit
afterwards. The automated tests simulate low blink rates and recovery.

## Adaptive processing

At normal thermal status with a face in view, EyeGuard checks every new frame
delivered to the analyzer. When adaptive processing is enabled and no face
is detected, the interval depends on whether the preview is visible.

| Time without a face | Preview visible | Preview hidden |
| --- | --- | --- |
| Under 2 seconds | Every new frame | Every new frame |
| 2 to under 10 seconds | 100 ms | 100 ms |
| 10 to under 30 seconds | 200 ms | 500 ms |
| 30 seconds or more | 500 ms | 1,000 ms |

The camera stays active. EyeGuard releases skipped frames before making a
bitmap or running MediaPipe. CameraX may also drop frames before the analyzer
receives them. A processed frame with a face ends absence throttling.
After a long absence the next check can take about one second in the
background, plus camera and processing delays. Blinks before that check
can be missed.

The hidden preview gets fewer UI updates. Tracking changes and reminders
still report immediately. When rotating tightly packed RGBA frames, EyeGuard
reuses the temporary input bitmap on the single analysis worker. The model
receives a separate bitmap that is released after each check.

### Reproduce the scheduling benchmark

From the Android directory, run
`./gradlew.bat :app:testDebugUnitTest --tests "*FramePacerTest" --rerun-tasks`
in PowerShell. The test replays 60 seconds of timestamped callbacks at 30 FPS.
This benchmark simulates a visible preview at normal thermal status.
The simulated detector only tells the scheduler whether a face is visible
when the scheduler accepts a frame.

| Simulated scene | Full speed checks | Adaptive checks | Skipped |
| --- | ---: | ---: | ---: |
| Face visible throughout | 1,800 | 1,800 | 0 |
| Face absent from second 10 until second 50 | 1,800 | 846 | 954 |
| Face absent throughout | 1,800 | 300 | 1,500 |

These are scheduling decisions. No model, camera or battery is used in this test.

### Compare two runs on a phone

1. Install the debug APK. Scroll to **Performance test**, switch **Adaptive
   processing** off and start monitoring. Keep the phone unplugged, screen on,
   brightness fixed and other apps consistent.
2. For a quick check, face the phone for 10 seconds, leave the frame for 40
   seconds and return for 10 seconds. Check that tracking resumes, blinks count
   and the distance marker returns. Stop and open **Performance test**.
3. Turn adaptive processing on and repeat. The panel keeps the last result
   for each mode in memory until the app process exits. Release builds always
   use adaptive processing and hide the panel.
4. For a battery comparison, repeat with longer matched sessions (e.g. 30
   minutes each), allow the phone to cool between runs and reverse the order
   on a second pair. Compare a normal reading session separately from a test
   with long periods away. Repeat a manual fast-blink count in both modes.

The switch changes only frame sampling. Both runs use the same bitmap reuse
and UI changes. FPS is completed model checks divided by session time.
Skipped counts exclude frames dropped by CameraX. CPU seconds are process-wide.
End PSS is a memory snapshot after closing the detector, not peak memory.
Battery temperature, percentage and charge difference (where available) are
for the whole phone. Short sessions may show no measurable battery change.
Do not infer a battery saving percentage from skipped checks.

## Gaming and thermal protection

For demanding games, expand the EyeGuard monitoring notification and tap
**Pause** to release the camera and model. EyeGuard does not inspect which
other apps you use. Tracking, reminders and calibration stop during a pause.
Use **Resume** in the notification or **Resume monitoring** in EyeGuard.
In automatic mode, locking and unlocking keeps a manual pause in place.
In a manual session, switching the screen off still ends the session.
**Stop** ends the session and disables automatic monitoring.

On Android 10 and later, EyeGuard uses the thermal status reported by Android.
The status is a severity level, independent of the battery temperature in °C.

| Android status | EyeGuard behaviour |
| --- | --- |
| 0 Normal, 1 Light, 2 Moderate | Normal processing with no thermal frame cap |
| 3 Severe, 4 Critical | Same processing, though Android may throttle the phone |
| 5 Emergency, 6 Shutdown | Pause monitoring and release the camera and model |

After a heat pause, the first valid reading of 0–4 allows monitoring to
resume without a countdown. A missing reading cannot restart the camera.
The service listens for changes and checks every 10 seconds while awake
as a fallback. A manual pause, screen lock or stopped session still blocks
the camera. Pausing resets pending blinks and reminder windows while keeping
session totals and the last completed calibration. Adaptive processing for an
absent face still applies. Android can restrict the camera or shut down the
device before the app gets a chance to resume.

In a debug build, open **Performance test** to see the current **Thermal
status** and the highest status observed during the monitoring session.
The last peak stays in memory after Stop until a new session or app restart.
Levels 3 and 4 already indicate substantial thermal stress. Consider pausing
manually if the phone feels hot or starts lagging. Use simulated status
transitions in `ThermalGuardTest` to check recovery without heating a device.

Android 8/9 do not expose this thermal-status interface; existing screen-lock
and manual-stop behavior remains unchanged. This protection is not a measured
battery-saving guarantee. Compare performance on a real device with normal
and heavy app usage to evaluate the effect.

To verify without deliberately heating the phone, enable automatic monitoring
and switch to another app. Pause from the notification and check that the
camera indicator clears. Lock and unlock, verify it stays off, then resume.
Check that tracked time excludes the pause. Stop while paused and make sure
unlocking no longer starts monitoring. A pause interrupts the battery test.

## Battery comparison (debug only)

Use **Performance test → Battery comparison** to estimate how much extra
charge the phone uses while EyeGuard monitors your eyes.

1. Unplug the phone, set a fixed brightness and choose an activity you can
   repeat, such as watching the same downloaded video. Keep lighting, phone
   position, network settings and starting battery temperature similar.
2. Stop monitoring. Tap **Start 30 min · Monitoring off** and switch to the
   chosen activity. Keep the screen on. Return to the panel at 30 minutes
   and check that the run was saved.
3. Let the phone cool. Enable **Adaptive processing**, start monitoring and
   wait for eye tracking. Tap **Start 30 min · Monitoring on**, repeat the
   activity and return at 30 minutes. Wait for the result before stopping
   monitoring. The timer never starts or stops the camera.
4. Save a screenshot. Use **Clear comparison** and repeat in reverse order
   to see how much the result varies.

Screen off, plugging in, switching monitoring state or calibrating interrupts
a run. Android may suspend or close EyeGuard during the off run. If the
final reading is over one minute late or the process closes, repeat the run.
Only the two completed summaries and an interruption flag are kept locally
for this test. No new background service or permissions are required.

The difference is monitoring on minus off. Charge is normalised to 30 minutes
using elapsed time. Phones without a usable charge counter show rounded
percentage points when available. Battery warming compares the change from
start to finish in each run. Peak temperature is sampled about every 30
seconds. These readings cover the whole phone and vary with other activity.
CPU time and end memory (PSS) describe EyeGuard's process. Check the tracked
minutes before comparing runs. The panel flags less than 90% eye tracking
so a long absence is easy to spot.

## Viewing distance

The gauge estimates eye-to-front-camera distance in centimetres. It uses the
same face landmarks as the blink monitor. No second detector, manual distance
entry or additional permissions are needed. Distance reminders use fresh
measurements. Only daily aggregates are saved for statistics.

- CameraX supplies the selected camera's focal length and sensor geometry.
  EyeGuard accounts for the active area and the analysis stream's aspect ratio
  before rotating the image. It assumes a centred crop and default zoom.
- Look straight at the camera with both eyes visible. During the first half
  second or more, EyeGuard uses both iris widths and an assumed 11.7 mm iris
  diameter to estimate the span between the outer eye corners. That span is
  learned again after a gap of more than one second without a valid sample.
- The estimate is focal length in pixels × learned span in cm / projected
  eye-corner span in pixels, with compensation for mild head turns. A rolling
  median and a small dead band reduce jitter. A blink can hold the last
  estimate for 400 ms. Losing the face clears the marker and leaves the scale.
- The gauge covers 0–150 cm. Estimates outside 5–150 cm, poor iris detail,
  cropped eyes or large head turns can leave it blank. These are numerical
  limits, not a validated measurement range. Cameras with missing metadata or
  multiple reported focal lengths show **Lens details unavailable**. Blink
  monitoring continues independently.

For a device check, compare the displayed value at 20, 30 and 45 cm with a
ruler measured from the front camera to eye level. Repeat in portrait and
landscape. Check that a blink keeps the marker steady and covering the camera
clears it. Note missed readings as well as errors. Differences in iris size,
camera processing and head angle can bias the estimate. This is a camera
estimate, not a depth sensor or a medical measurement.

Unit tests use synthetic observations. Measure missed and extra blinks against
manual labels, camera availability across app switches, battery drain and heat
on physical devices before drawing conclusions about reliability.
