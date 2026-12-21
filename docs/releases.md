# Builds and releases

## Checks before tagging

Pushes and pull requests to `main` run checks for the affected app. Changes to
`shared/models/` run both. A release tag runs the matching checks again on its
own commit. The two release workflows create independent GitHub releases.

| Platform | Tags | Output |
| --- | --- | --- |
| Windows | `desktop-vX.Y.Z` | `desktop/src-tauri/target/release/bundle/nsis/*-setup.exe` |
| Android | `android-vX.Y.Z` | `android/app/build/outputs/apk/release/app-release.apk` and `android/app/build/outputs/bundle/release/app-release.aab` |

Existing numeric `v*` tags still trigger Windows releases. Use a single tag
per release. Confirm the version in the built package before pushing a tag.

## Windows

Keep the desktop package, npm lockfile, Cargo manifest, Cargo lockfile and
Tauri version consistent. In `desktop/`, run `npm ci`, `npm test`,
`npm run test:eval` and `npm run tauri build`. Test the resulting installer on
Windows. The publish job uses the installer produced by the build job.
Windows code signing is not configured.

## Android

Update `versionName` and increment `versionCode` in `android/app/build.gradle.kts`.
Test the debug APK on real hardware. Use a backed-up, dedicated signing key
for distribution and keep it outside the repository.

| GitHub Actions secret | Purpose |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64 of the binary release keystore |
| `ANDROID_STORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_ALIAS` | Signing key alias |
| `ANDROID_KEY_PASSWORD` | Signing key password |

The signing step requires all four secrets. It decodes the key into the
runner's temporary directory, signs the packages, verifies the APK and removes
the temporary key. Restrict who can create release tags and change workflows.
The GitHub release includes both files. Google Play submission is separate.

For a local signed build, supply `EYEGUARD_KEYSTORE` as an absolute path and
set `EYEGUARD_STORE_PASSWORD`, `EYEGUARD_KEY_ALIAS` and `EYEGUARD_KEY_PASSWORD`
in the current process. Run the following inside `android/`.

```powershell
.\gradlew.bat --no-daemon :app:assembleRelease :app:bundleRelease
```

Without signing configuration the local release outputs are unsigned. Keep
debug builds and test keys out of distribution.
