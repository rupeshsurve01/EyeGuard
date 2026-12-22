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

The mobile reminder checks for fewer than 50 detected blinks in five tracked
minutes. After a reminder, checks pause for 15 tracked minutes. The alert is
silent and expires after 12 seconds. Its presentation depends on Android
notification settings. These are prototype settings, not medical thresholds.

## Viewing distance

The gauge estimates eye-to-front-camera distance in centimetres. It uses the
same face landmarks as the blink monitor. No second detector, manual distance
entry or additional permissions are needed. This version shows a live reading
only. It does not send distance alerts or save a distance history.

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
