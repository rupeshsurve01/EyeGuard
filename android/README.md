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
simpler temporal detector. It does not yet include desktop pitch compensation,
low-light filtering, personal calibration or viewing distance.

The app reports detected blinks, blinks in the last 60 tracked seconds and
total tracked time. Tracking requires consecutive usable frames within 250 ms.
Video is neither saved nor uploaded. Counts stay in memory and are replaced
on the next session. No account is needed.

The mobile reminder checks for fewer than 50 detected blinks in five tracked
minutes. After a reminder, checks pause for 15 tracked minutes. The alert is
silent and expires after 12 seconds. Its presentation depends on Android
notification settings. These are prototype settings, not medical thresholds.

Unit tests use synthetic observations. Measure missed and extra blinks against
manual labels, camera availability across app switches, battery drain and heat
on physical devices before drawing conclusions about reliability.
