# Tauri + React + Typescript

This template should help get you started developing with Tauri, React and Typescript in Vite.

## Recommended IDE Setup

- [VS Code](https://code.visualstudio.com/) + [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) + [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer)

## Development

EyeGuard uses GitHub Actions for continuous integration and automated build verification.

## Webcam blink monitoring

At your usual working distance, choose **Blink settings → Calibrate** and blink
naturally about five times over 12 seconds. EyeGuard uses the median resting
score and the typical peak rise for each eye. It requires at least three
distinct paired closures and limits amplification of weak signals. Failed
calibration leaves existing settings unchanged. Calibration samples are
discarded after fitting. The profile lasts until the camera stops or changes.
Calibration time is marked as a gap and its blinks are excluded.

Compare ten manually counted blinks with the change in the session total.
Repeat under different lighting and note missed and extra events separately.
Matching totals alone cannot establish accuracy. The camera requests 720p
at 60 fps where available. Actual processing speed depends on the device.

Start the desktop app with `npm run tauri dev`. On the Dashboard, select the
laptop webcam and start it. Green points show the detected eyelid landmarks.
The session count increments after both eyes close and reopen. A rolling
60-second count becomes available after the first minute.

The MediaPipe model and WASM runtime are bundled in `public/mediapipe`, so this
feature processes frames locally and works without downloading a model at
runtime. Start or stop the camera from the sidebar on any page. Navigation
preserves the session, calibration and rolling counts. Stopping, switching
cameras or quitting releases the current session. Camera access is opt-in
each time the app starts.

When available, MediaStreamTrackProcessor reads frames directly from the
camera while the desktop window is minimised. Older runtimes use preview
callbacks, which may pause in the background. If Windows suspends capture,
the app excludes missing frames from reminder calculations. A tracking gap
over five seconds restarts the five-minute average. Keep desktop notifications
enabled to see floating reminders outside EyeGuard.

Run `npm test` to check the counting state machine and `npm run build` to build
the frontend. `tests/model-smoke.html`, served from the repository root over
localhost, checks model loading and inference on a blank canvas without using
a camera.

Blink thresholds are provisional. Compare the count with manual observation
under different lighting, camera angles and eyewear. No accuracy percentage is
claimed. Inference currently runs on the UI thread, so slower devices may miss blinks. The rolling count includes only
detected events. Time spent out of view remains part of the rolling window.

## Smart blink reminders

With the camera running, EyeGuard divides the number
of detected blinks in the last five minutes of reliable tracking by five.
The live one-minute count is separate. Brief tracking gaps pause collection.
More than five seconds without usable tracking restarts the sample. Idle time,
calibration, missing eyes, very dark frames and processing below 10 fps are excluded.

| Detected blinks in five minutes | Average per minute | Minimum time since last blink reminder |
| --- | --- | --- |
| 0–24 | Below 5 | 15 minutes |
| 25–49 | 5 to below 10 | 30 minutes |
| 50 or more | 10 or more | No reminder |

The first eligible reminder can appear as soon as the average is available.
The current rate determines the interval from the last reminder, even across
restarts. Messages rotate within each range. The limits are prototype settings,
not diagnostic criteria. Missed blinks can affect the estimate.

The silent card fades away after five seconds. With desktop notifications off,
blink prompts appear inside EyeGuard only. Preview gentle reminder works without
a camera and does not affect automatic timing. Other timed reminders are independent.

## Daily blink history

Statistics shows today and seven-day periods in local calendar time. History
starts with the first tracked session after this feature is installed. Each
day stores only a blink count and reliable tracking duration in localStorage.
Idle time, calibration and unreliable observations are excluded using the
same checks as smart reminders. Rates appear after one tracked minute.
The seven-day rate divides total blinks by total tracked minutes.

Counts are saved on each detected reliable blink, approximately once a
second during tracking, and when the camera stops or the page closes.
Records stay on this device until the app's local data is cleared.

## Windows system tray

Closing the main window hides EyeGuard when its tray icon is available.
An already running camera remains on. Closing never starts a camera.
Left-click the icon to reopen EyeGuard. Hover for camera status or
right-click for Open EyeGuard, Stop camera and Quit EyeGuard.
Quit ends monitoring and exits the app. If tray setup fails, closing
the main window exits normally. Background tracking still depends on
the WebView continuing to receive frames.

## Experimental camera-distance estimate

The Dashboard now estimates distance automatically from the horizontal iris
landmarks already returned by Face Landmarker. No distance entry is required.
It assumes an iris diameter of 11.7 mm and a 70-degree horizontal camera field
of view. The standard web camera API does not supply focal length. Therefore,
the default reading is explicitly a rough, uncalibrated estimate and may be
substantially wrong for a different lens, zoom or video crop. It is not a
measured screen distance or a validated ergonomic assessment.

About this estimate optionally accepts a known horizontal field of view,
stored locally per camera. Do not use a diagonal FOV specification. Even a
known FOV does not remove individual iris-size variation or tracking errors.
A phone away from the display estimates distance to that phone.

The estimate uses both eyes, a frontal-head check, minimum iris detail and
open-eye scores. Missing, dark or turned-face frames clear the reading immediately. During a
brief blink the last estimate is held, labelled as such, for at most 400 ms
since the last usable frame. Longer closures clear it. A short median filter
requires at least 200 ms of observations and reduces jitter. Values are rounded
to 1 cm below 25 cm, otherwise to 5 cm, with a small margin at rounding
boundaries to reduce flicker. This display precision does not imply accuracy.
The numerical estimate range is 5-150 cm; actual camera focus and face tracking
can limit the usable range. Cropped eyes or a missing face produce an explanatory
message rather than a guessed distance. Changes
to video dimensions or viewing angle reset the filter. Camera
stop, tracking interruption and camera changes clear the reading. No distance
notifications are enabled in this version.

Validation still required on real webcams: compare displayed values at measured
30, 50 and 70 cm, with different users and lighting. Check turning away,
blinking, stopping, switching cameras and changing the viewing-angle setting.
Confirm the blink counter still performs acceptably. Automated tests check
geometry, invalid inputs and smoothing, not real-world measurement accuracy.
