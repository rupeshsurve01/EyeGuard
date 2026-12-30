# BlinkSentry for Windows and EyeGuard for Android

Both apps monitor blinks locally during screen use. The Windows app and the
Android prototype build independently from this repository. Each package
includes the face model and runs without a connection to the other app.

| Project | Build tools | Main output |
| --- | --- | --- |
| [Desktop](desktop/README.md) | React, TypeScript, Tauri and Rust | Windows NSIS installer |
| [Android](android/README.md) | Kotlin, Compose, CameraX and MediaPipe | APK and Android App Bundle |
| [Shared model](shared/models/README.md) | MediaPipe Face Landmarker | Verified model input for both clients |

## Get started

Run these commands from the repository root in PowerShell. For a clean
checkout, install the prerequisites in the relevant app's README first.

### Windows

```powershell
npm run setup:desktop
npm run tauri dev
```

The root npm scripts forward commands to `desktop/`, which owns the npm lockfile
and Rust crate. You can also run `npm ci` and all desktop commands directly
inside that folder. The Android project does not require npm or Rust.

### Android

Open `android/` in Android Studio or run the wrapper with the Android SDK and JDK configured.

```powershell
Set-Location android
.\gradlew.bat :app:testDebugUnitTest :app:assembleDebug
```

Use the APK under `android/app/build/outputs/apk/debug/` for local testing.

## Development and distribution

- [Application boundaries and future platforms](docs/architecture.md)
- [Independent builds, signing and releases](docs/releases.md)
- [Desktop blink evaluation](desktop/evals/README.md)

Keep participant footage, personal data, signing keys and local build output
out of Git. The desktop evaluation tool is for reviewed clips. Synthetic unit
tests alone do not establish real-world detection accuracy.

## Licensing

No project-wide licence has been declared. Review the model and third-party
licences separately before distributing a product.
