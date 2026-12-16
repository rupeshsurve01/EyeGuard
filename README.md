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
