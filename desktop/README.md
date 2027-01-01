# BlinkSentry

<div align="center">

**A privacy-first desktop companion for healthier screen habits**

[![Version](https://img.shields.io/badge/version-0.1.0-teal.svg)](package.json)
[![Platform](https://img.shields.io/badge/platform-Windows-0078D4.svg)](src-tauri/tauri.conf.json)
[![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB.svg)](https://v2.tauri.app/)
[![React](https://img.shields.io/badge/React-19-61DAFB.svg)](https://react.dev/)
[![License](https://img.shields.io/badge/license-TBD-lightgrey.svg)](#license)

BlinkSentry uses your webcam to understand eye activity and encourage better
break habits while keeping every frame on your device.

</div>

## Why BlinkSentry?

Long screen sessions can lead to dry eyes, poor posture, and unhealthy
proximity to the display. BlinkSentry turns a standard webcam into a local,
real-time wellness monitor without uploading video or recording images.

## Features

| Feature | What it does |
| --- | --- |
| **Blink monitoring** | Detects blinks, tracks session totals, and displays a rolling blink rate. |
| **Passive viewing** | Keeps the desktop session running while you read or watch a lecture with the camera on. |
| **Smart reminders** | Compares blink rates before and after a reminder and adjusts follow-up timing. |
| **Viewing distance** | Estimates screen distance from face landmarks and highlights prolonged close viewing. |
| **20-20-20 and custom reminders** | Schedules breaks, hydration, stretching, and other personal wellness prompts. |
| **Daily statistics** | Shows blink activity, tracking time, and close-viewing history across seven-day windows. |
| **Camera controls** | Supports camera selection, live status, and graceful handling of permission or device errors. |
| **Desktop integration** | Runs as a Windows desktop app with system-tray controls and lightweight notifications. |
| **Local-first privacy** | Processes frames locally and keeps monitoring summaries and preferences on the computer. |

> Viewing-distance estimates are experimental and may be affected by camera
> angle, lighting, glasses, zoom, and cropping.

## How It Works

```text
Webcam
   |
   v
Adaptive low-light correction
   |
   v
MediaPipe Face Landmarker
   |
   +--> Blink detection and calibration
   |
   +--> Viewing-distance estimation
   |
   v
Local activity history + wellness reminders
```

The React interface runs inside a Tauri desktop shell. MediaPipe performs face
landmark inference locally, while the Rust backend provides Windows integration
such as tray controls and desktop notifications.

### Windows camera and startup behaviour

- **Launch at sign-in** is optional in the unpackaged Windows release, including the NSIS installation. It registers the current executable with `--background` for the signed-in user. Windows Startup Apps can override this choice. Development builds need a running Vite server, so registration is disabled there. A future Store package needs its own manifest startup task.
- To enable hands-free monitoring, start the preferred camera once, then turn on **Launch at sign-in** and **Start camera at sign-in** in Settings. Only the approved device is requested. To change it, disable automatic camera startup, start the new camera and enable automatic camera startup again. Disabling camera features or launch at sign-in clears automatic camera consent.
- Sign-in launches stay in the tray. The tray menu opens the dashboard, stops the current session or quits. An ordinary first launch opens setup with the camera off. Existing foreground registrations stay unchanged until the user switches startup off and back on.
- Windows runs one instance per sign-in session. Opening BlinkSentry again restores the existing window, including from the tray, without restarting the camera or reminders. A second `--background` launch exits quietly. Choose **Quit** in the tray to end the process before launching a different build.
- The floating reminder window starts on the first desktop notification. BlinkSentry waits for its listener before sending that reminder and reuses the window until the app quits.
- Locking Windows releases the stream. Unlocking requests the previous device once if it was live. A new session starts with fresh calibration and counters. Saved daily totals remain. A pending camera request, a stopped session or a detector failure cannot trigger automatic restart.
- For a call, right-click the tray icon and choose **Pause monitoring** for 15 minutes, 30 minutes or 1 hour. This releases the camera. The dashboard shows the scheduled return time. Choose **Resume monitoring** to return early or **Stop camera** to cancel. A pause expires only in this running instance. If Windows is locked when it expires, the app waits for unlock.
- Resuming starts a fresh tracking session on the same device. If the device is busy, BlinkSentry makes one attempt and leaves the camera off. After a disconnect, a muted camera track or sustained loss of preview frames, fix the problem and choose **Retry camera**. Use **Start camera** after a detector failure or failed restart. BlinkSentry does not scan running meeting apps or automatically switch cameras.
- Pausing stops camera-based reminders and tracking. Independent break and water timers continue.

### Adaptive blink reminders

The first reminder needs five minutes of reliable tracking below an average
of 10 blinks/min. Short tracking gaps pause the clock. Gaps over five seconds
start a new window. After each reminder, BlinkSentry waits for two more tracked
minutes, then compares the latest two-minute rate with the rate at the reminder.

| Latest rate or change | Response |
| --- | --- |
| 10 or more | Stop follow-ups and collect a fresh five-minute window. |
| Up by at least 2, still below 10 | Show progress on the dashboard. Allow seven tracked minutes from the last reminder before another break suggestion. |
| Below 5 without that improvement | Follow up after three tracked minutes from the last reminder. |
| 5 to under 10 without that improvement | Follow up after five tracked minutes from the last reminder. |

Changes smaller than 2 blinks/min are treated as steady. A fall of at least
2 shows both rates on the card. A recovery of at least 2 reaching 10 can
trigger one optional acknowledgement (off by default). These thresholds
control reminder timing and have no diagnostic meaning.

Three automated blink cards in a rolling 15-minute period start a 15-minute
quiet period from the third card. Only the last three send times and settings
are saved for reminders. Open **Camera & reminder settings** on the dashboard
to adjust distance limits and enable recovery notifications.
Distance and scheduled reminders have independent timers.

### Quick blinks and head tilt

BlinkSentry counts on reopening. For brief, incomplete camera samples, it checks
up to 220 ms of recent measurements for both eyelids narrowing and reopening
with a matching rise and fall in both closure scores. The gap and score peaks
can fall on adjacent frames up to 45 ms apart. During the usual 200 ms cooldown,
a second count requires a fresh dip in both eyes and at least 120 ms between
counts. Normally the detector looks for at least 40 ms of reopening. A single
open frame can separate two pronounced blinks when the next dip occurs at
least 60 ms after the previous count. Strong changes in both eyelid gaps and
closure scores can also confirm a partial reopening.

When samples are 65–150 ms apart, a separate check looks back up to 550 ms
for a sharp onset followed by recovery in both eyes. This check requires
stable head pitch and continuous measurements. It uses the same model output
and makes no additional camera or model calls.

A head tilt of about six degrees clears the current blink sequence and starts
learning the usual eye opening at the new angle. Three consistent frames can
establish an initial reference. The gap is measured perpendicular to the line
between the eye corners, ignoring sideways shifts. The session total stays intact.
If you calibrated the camera, BlinkSentry temporarily uses the original model
scores away from the calibrated angle and reapplies your calibration on return.
These thresholds are provisional. Blinks during a change of pose or between
captured frames can still be missed.

### How low-light correction works

Every 350 ms, BlinkSentry samples a small area around the eyes, or the centre of
the frame while looking for a face. In dim light, a WebGL 2 gamma filter lifts
shadows while preserving highlights. The boost is capped at 2.4× to limit noise.
If the filter is unavailable, BlinkSentry uses the browser's brightness filter
where supported. Normal lighting needs no correction.

Only frames sent to MediaPipe are adjusted. The preview stays unchanged.
When the raw sample falls below 13 on a 0–255 brightness scale, BlinkSentry
pauses blink counting and distance estimates until the lighting improves.
The filter cannot recover detail lost to darkness or motion blur.

If a dim webcam feed looks grainy, try **Camera & reminder settings → Reduce low-light
noise**. This optional setting starts off each time you launch the app.
It smooths small differences between neighbouring pixels in shadows before
gamma correction. It uses only the current frame to avoid leaving trails
behind moving eyelids. The status line indicates when it is running.
Without support for this filter, the usual low-light correction stays active.
Turn it off if your processed frame rate drops or more blinks are missed.

### How desktop activity works

BlinkSentry checks Windows input once a second. After 60 seconds without input,
a recent face detection in sufficient light keeps both the active time and
the continuous session running. The dashboard shows **Passive viewing**.
This indicates presence only. BlinkSentry cannot tell where you are looking.

With no recent input, a two-second gap in face detections pauses active time
and resets the continuous session at the next check. Stopping the camera
clears the presence signal. With the camera off, only Windows input counts.
At sign-in the camera starts only with explicit permission. Blink and distance statistics still
require valid measurements. The last face detection time stays in memory.

## Screenshots

Screenshots are coming soon. In the meantime, run the app locally to explore the
Dashboard, Statistics, Reminders, and Settings views.

## Getting Started

### Prerequisites

- Windows 10 or Windows 11
- [Node.js](https://nodejs.org/) 22.12+ for the build and test scripts
- [Rust](https://www.rust-lang.org/tools/install) with Cargo
- [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/)
  with **Desktop development with C++**, the MSVC x64/x86 tools and a Windows SDK
- WebView2 (included with supported Windows versions)
- A webcam

### Install

```powershell
git clone https://github.com/rupeshsurve01/EyeGuard.git
Set-Location EyeGuard\desktop
npm ci
```

### Run in Development

```powershell
npm run tauri dev
```

If Vite starts but Cargo reports `failed to find tool "cl.exe"`, open Visual
Studio Installer, choose **Modify** for Build Tools and check the C++ workload
and SDK above. Reopen PowerShell after installation and rerun the command.
See the [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/#windows).

Allow camera access when prompted. BlinkSentry uses the bundled MediaPipe model and
WASM runtime, so inference does not require a remote API. Keep the repository's
`shared/models` directory alongside `desktop`. The Vite configs stage a verified
copy into `public/mediapipe` for development, evaluation and production builds.

### Build the Windows Installer

```powershell
npm run tauri build
```

The NSIS installer is generated under `src-tauri\target\release\bundle\nsis`.

### Upgrading from EyeGuard

BlinkSentry keeps the desktop app identifier and local storage keys so the
same Windows profile can reuse existing preferences and statistics. Exit
EyeGuard from its tray menu before starting BlinkSentry. Windows may list
both applications separately. They share local data, so avoid running both
at once or selecting an option to delete app data when removing EyeGuard.

The installer carries over **Start with system** only when the existing
EyeGuard startup command matches the previous installation. Check upgrades
with startup both enabled and disabled. After signing back in, verify that
only the opted-in installation launches. Check tray-only and automatic camera
startup separately, then verify lock, unlock, tray Stop, manual relaunch and
uninstall with both legacy and current registration names.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite frontend only. |
| `npm run tauri dev` | Run the full Tauri desktop app. |
| `npm run build` | Type-check and build the frontend. |
| `npm test` | Run the Node test suite. |
| `npm run tauri build` | Create the production Windows installer. |

## Privacy

On first launch, Welcome, Privacy and Preferences guide you through setup.
Back keeps your choices in memory. Open dashboard applies them. Skip setup
discards edits, leaves camera features and new history off, and keeps existing
notification and Windows startup preferences. Both paths save the privacy
choice so setup stays closed on later launches. Existing users with a saved
choice go straight to the app. Setup never opens the webcam or enables automatic
camera access.

To preview setup without changing your installed app, run `npm run dev` and
open `http://localhost:1420/` in a fresh private browser window. Refresh after
finishing to check that the dashboard opens directly. Verify Windows startup
separately in the unpackaged Windows release.

The [Windows privacy policy](PRIVACY.md) is bundled with the app and available
offline at first launch and in Settings. Camera monitoring and daily summaries
are separate choices. The camera starts only on request or when Windows resumes
a previously active session. Timed reminders also work without camera access.

Setup preselects camera features and daily statistics. Either switch can be
turned off independently before finishing. Choosing a 7, 30 or 90 day limit requires
confirmation before older records are removed. Users can also keep summaries
until deleted, pause new records, or delete existing summaries without changing
preferences. Stopping new records preserves previous days. Deleting history
does not end a live session or disable future saves.

For release, publish the reviewed policy at a stable public URL, confirm the
support contact and enter the URL in Partner Center. Test the packaged app
with the camera off and on, then verify Settings, reminders and local model
loading without a network connection.

## Project Structure

```text
EyeGuard/desktop/
|-- src/                  # React application
|   |-- components/       # Dashboard and monitoring UI
|   |-- hooks/            # Camera, blink, activity, and reminder logic
|   |-- lib/              # Detection, history, and reminder utilities
|   `-- pages/            # Dashboard, Statistics, Reminders, Settings
|-- src-tauri/            # Tauri desktop shell and Windows integration
|-- public/mediapipe/     # WASM runtime and generated local model copy
|-- tests/                # Unit and browser smoke tests
`-- scripts/              # Local diagnostics
```

## Technology

- [React 19](https://react.dev/)
- [TypeScript](https://www.typescriptlang.org/)
- [Vite](https://vite.dev/)
- [Tailwind CSS](https://tailwindcss.com/)
- [Tauri 2](https://v2.tauri.app/)
- [MediaPipe Tasks Vision](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker)
- [Rust](https://www.rust-lang.org/)

## Testing

```powershell
npm test
npm run build
```

The test suite covers blink counting, calibration, history, low-light behavior,
distance reminders, viewing-distance logic, and camera frame handling.

With `npm run dev` running, open `/tests/lowLight.html` on the dev server
to check exposure, orientation, resizing and MediaPipe with synthetic frames.
The page reports which filter ran and does not access your webcam.

### Measure background performance on Windows

Open one installed BlinkSentry release. From the repository root in PowerShell, run

```powershell
.\desktop\scripts\measure-eyeguard.ps1 -Compare -Seconds 60 | Format-Table -AutoSize
```

Follow the prompts for four runs with the dashboard closed to the tray. Start
with the camera off, track your face, step out of view with monitoring still
on, then select **Stop camera** from the tray without quitting. Each run
allows five seconds to settle. Stay unlocked and keep
lighting, screen brightness, power mode and other apps consistent. Check that
tracking still works afterwards. The script reads process counters and power
status only. You control the camera and should stop it when finished.

- **CPU %** includes BlinkSentry and its WebView2 workers as a share of total
  CPU capacity. **Delta** is the difference from camera off in percentage points.
- **Host** and **WebView** are mean private committed memory in MiB for
  BlinkSentry's native process and its WebView2 workers respectively. WebView
  includes the interface, MediaPipe and other browser work. This cannot isolate
  the model's memory. **Avg**, **Peak** and **End** describe the combined total.
- Compare **Stopped** with **Camera off**. A difference can include cached
  memory or a reminder window created during the run. Repeat the cycle in
  the same process to check for continuing growth. Test the first floating
  reminder separately after a fresh launch with desktop alerts enabled.
- **Battery** shows the whole laptop's charge at the start and end, or N/A
  when plugged in or unavailable. Short runs often show no change. For battery
  comparisons repeat with `-Seconds 1800` unplugged under similar conditions.

Omit `-Compare` for one measurement in the current state. No report is saved.
Run `.\desktop\tests\desktopProfile.test.ps1` to check the process accounting
with simulated workers.

## Contributing

Contributions are welcome.

1. Fork the repository.
2. Create a focused feature branch.
3. Make your changes and add or update tests.
4. Run `npm test` and `npm run build`.
5. Open a pull request with a clear description and screenshots when applicable.

## License

No license has been added yet. Add a `LICENSE` file before distributing or
reusing the project commercially.

---

<div align="center">

Built to help you look after your eyes without giving up your privacy.

</div>
