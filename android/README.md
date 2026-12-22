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

1. Tap **Start monitoring**. Allow camera access and notifications so the active
   session and its Stop control are visible. There is no microphone permission.
2. Face the camera. Check that tracking starts and count ten natural blinks
   manually. Compare the total, then try a wink and a long closure separately.
3. Cover the camera. Tracked time should pause. After a gap over five seconds
   the rolling windows start fresh while the session total is retained.
4. Switch to a reading app. Look for the ongoing notification. Return after
   a minute and check that tracked time advanced. Try rotating the phone.
5. Tap **Stop** in the notification. Check that the camera indicator disappears.
   Repeat using the in-app button and then by switching off the screen.

## What the numbers mean

The detector compares both eye closure scores with perpendicular eyelid gaps
from 12 landmarks. A blink needs a closure and a reopening. The first Android
version shares the model and geometry with the desktop version but has a
simpler temporal detector. It does not yet include desktop blink pitch
compensation, low-light filtering or personal blink calibration.

The app reports detected blinks, blinks in the last 60 tracked seconds and
total tracked time. Tracking requires consecutive usable frames within 250 ms.
Video is neither saved nor uploaded. Counts stay in memory and are replaced
on the next session. No account is needed.

## Smart reminders

Tap **Reminders** in the top right, beside EyeGuard. Debug builds show the
installed version under the app name. Set the blink target (6-16
blinks/min), recovery feedback and distance limit (25–45 cm), then tap
**Save**. Changes apply to a running session. Turning off reminders leaves the
ongoing camera notification and its Stop button available.

- **Blink** starts with a rolling five-minute average below the chosen target
  (default 10 blinks/min). After an alert, EyeGuard checks the most recent two
  tracked minutes and compares them with the rate in that alert.
- **Recovery** ends follow-ups when the two-minute average reaches the target.
  EyeGuard can send one improvement message, then waits for five fresh tracked
  minutes. Turning off recovery messages still ends follow-ups.
- **Follow-ups** require the five-minute average to remain low. Wait seven
  tracked minutes after the previous alert if the recent rate improved by at
  least two blinks/min but is still below target. Otherwise wait three minutes
  if the rate is below half the target, or five minutes in other cases.
- **Distance** triggers below the selected limit (default 30 cm) for 30
  seconds, or below 20 cm for 15 seconds. Invalid or blink-held readings do
  not count. Moving back resets the relevant timer. A gap between frames over
  750 ms or more than two seconds without a valid estimate resets both.
  Distance alerts have a 15-minute cooldown.
- **Quiet time** applies across all automatic alerts, even after a restart.
  Alerts are at least two minutes apart. Three alerts within 15 minutes start
  a 15-minute pause after the third. Distance gets priority in a tie. The app
  stores preferences and recent alert timestamps locally, without saving
  measurements or camera frames.

These defaults are adjustable product settings, not medical thresholds.
Automatic reminders are silent by default, appear in the app over the preview and
expire after 12 seconds. Android controls how system notifications appear.

1. With the camera off, tap **Reminders** and **Test blink**. Allow notifications
   if prompted. Swipe down to check the notification panel.
2. Tap **Test distance**. It replaces the previous test. Samples stay until
   opened or dismissed and do not change any automatic reminder timers.
3. If blocked, tap **Notification settings**, enable the app or the affected
   category and test again. If the sample only appears in the panel, check
   pop-up or floating notifications for that category. Android keeps existing
   category settings across app updates.

For a quick device check, set the limit to 45 cm and keep a stable reading
below it for 30 seconds. Check the distance reminder, move back and confirm
that a second alert does not arrive immediately. Restore your preferred limit
afterwards. The automated tests simulate low blink rates and recovery.

## Adaptive processing

While MediaPipe detects a face, EyeGuard checks every new frame delivered to
the analyzer. A blink, an unclear distance estimate or switching to a reading
app does not slow the detector down. With no face, the analyzer checks less often.

| Time without a face | Minimum interval between checks |
| --- | --- |
| Under 2 seconds | Every new frame |
| 2 to under 10 seconds | 100 ms |
| 10 to under 30 seconds | 200 ms |
| 30 seconds or more | 500 ms |

The camera stays active. EyeGuard releases skipped frames before making a
bitmap or running MediaPipe. CameraX may also drop frames before the analyzer
receives them. A processed frame with a face restores full speed immediately.
After a long absence, the next check can take about half a second plus camera
and processing delays. Blinks before that check can be missed.

The hidden preview gets fewer UI updates. Tracking changes and reminders
still report immediately. When rotating tightly packed RGBA frames, EyeGuard
reuses the temporary input bitmap on the single analysis worker. The model
receives a separate bitmap that is released after each check.

### Reproduce the scheduling benchmark

From the Android directory, run
`./gradlew.bat :app:testDebugUnitTest --tests "*FramePacerTest" --rerun-tasks`
in PowerShell. The test replays 60 seconds of timestamped callbacks at 30 FPS.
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

## Viewing distance

The gauge estimates eye-to-front-camera distance in centimetres. It uses the
same face landmarks as the blink monitor. No second detector, manual distance
entry or additional permissions are needed. Distance reminders use fresh
measurements. EyeGuard does not save a distance history.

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
