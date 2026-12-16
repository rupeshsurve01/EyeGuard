# EyeGuard

<div align="center">

**A privacy-first desktop companion for healthier screen habits**

[![Version](https://img.shields.io/badge/version-0.1.0-teal.svg)](package.json)
[![Platform](https://img.shields.io/badge/platform-Windows-0078D4.svg)](src-tauri/tauri.conf.json)
[![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB.svg)](https://v2.tauri.app/)
[![React](https://img.shields.io/badge/React-19-61DAFB.svg)](https://react.dev/)
[![License](https://img.shields.io/badge/license-TBD-lightgrey.svg)](#license)

EyeGuard uses your webcam to understand eye activity and encourage better
break habits while keeping every frame on your device.

</div>

## Why EyeGuard?

Long screen sessions can lead to dry eyes, poor posture, and unhealthy
proximity to the display. EyeGuard turns a standard webcam into a local,
real-time wellness monitor without uploading video or recording images.

## Features

| Feature | What it does |
| --- | --- |
| **Blink monitoring** | Detects blinks, tracks session totals, and displays a rolling blink rate. |
| **Passive viewing** | Keeps the desktop session running while you read or watch a lecture with the camera on. |
| **Smart reminders** | Prompts you when blink activity drops, with adjustable sensitivity and calibration. |
| **Viewing distance** | Estimates screen distance from face landmarks and highlights prolonged close viewing. |
| **20-20-20 and custom reminders** | Schedules breaks, hydration, stretching, and other personal wellness prompts. |
| **Daily statistics** | Shows blink activity, tracking time, and close-viewing history across seven-day windows. |
| **Camera controls** | Supports camera selection, live status, and graceful handling of permission or device errors. |
| **Desktop integration** | Runs as a Windows desktop app with system-tray controls and lightweight notifications. |
| **Local-first privacy** | Processes frames locally and stores only daily counts and tracked time. |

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

### Quick blinks and head tilt

EyeGuard counts on reopening. For brief, incomplete camera samples, it checks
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
If you calibrated the camera, EyeGuard temporarily uses the original model
scores away from the calibrated angle and reapplies your calibration on return.
These thresholds are provisional. Blinks during a change of pose or between
captured frames can still be missed.

### How low-light correction works

Every 350 ms, EyeGuard samples a small area around the eyes, or the centre of
the frame while looking for a face. In dim light, a WebGL 2 gamma filter lifts
shadows while preserving highlights. The boost is capped at 2.4× to limit noise.
If the filter is unavailable, EyeGuard uses the browser's brightness filter
where supported. Normal lighting needs no correction.

Only frames sent to MediaPipe are adjusted. The preview stays unchanged.
When the raw sample falls below 13 on a 0–255 brightness scale, EyeGuard
pauses blink counting and distance estimates until the lighting improves.
The filter cannot recover detail lost to darkness or motion blur.

If a dim webcam feed looks grainy, try **Blink settings → Reduce low-light
noise**. This optional setting starts off each time you launch the app.
It smooths small differences between neighbouring pixels in shadows before
gamma correction. It uses only the current frame to avoid leaving trails
behind moving eyelids. The status line indicates when it is running.
Without support for this filter, the usual low-light correction stays active.
Turn it off if your processed frame rate drops or more blinks are missed.

### How desktop activity works

EyeGuard checks Windows input once a second. After 60 seconds without input,
a recent face detection in sufficient light keeps both the active time and
the continuous session running. The dashboard shows **Passive viewing**.
This indicates presence only. EyeGuard cannot tell where you are looking.

With no recent input, a two-second gap in face detections pauses active time
and resets the continuous session at the next check. Stopping the camera
clears the presence signal. With the camera off, only Windows input counts.
The camera never starts automatically. Blink and distance statistics still
require valid measurements. The last face detection time stays in memory.

## Screenshots

Screenshots are coming soon. In the meantime, run the app locally to explore the
Dashboard, Statistics, Reminders, and Settings views.

## Getting Started

### Prerequisites

- Windows 10 or Windows 11
- [Node.js](https://nodejs.org/) 20.19+ or 22.12+
- [Rust](https://www.rust-lang.org/tools/install) with Cargo
- [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/)
- WebView2 (included with supported Windows versions)
- A webcam

### Install

```powershell
git clone https://github.com/rupeshsurve01/EyeGuard.git
Set-Location EyeGuard
npm install
```

### Run in Development

```powershell
npm run tauri dev
```

Allow camera access when prompted. EyeGuard uses the bundled MediaPipe model and
WASM runtime, so inference does not require a remote API.

### Build the Windows Installer

```powershell
npm run tauri build
```

The NSIS installer is generated under `src-tauri\target\release\bundle\nsis`.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite frontend only. |
| `npm run tauri dev` | Run the full Tauri desktop app. |
| `npm run build` | Type-check and build the frontend. |
| `npm test` | Run the Node test suite. |
| `npm run tauri build` | Create the production Windows installer. |

## Privacy

- Camera frames are processed on the device.
- No video or images are uploaded or saved.
- Daily blink counts, tracked duration, and distance summaries stay in local
  browser storage.
- Camera access can be stopped from the app or Windows system tray at any time.

## Project Structure

```text
EyeGuard/
|-- src/                  # React application
|   |-- components/       # Dashboard and monitoring UI
|   |-- hooks/            # Camera, blink, activity, and reminder logic
|   |-- lib/              # Detection, history, and reminder utilities
|   `-- pages/            # Dashboard, Statistics, Reminders, Settings
|-- src-tauri/            # Tauri desktop shell and Windows integration
|-- public/mediapipe/     # Bundled face-landmark model and WASM runtime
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
