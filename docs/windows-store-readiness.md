# EyeGuard for Windows • Microsoft Store readiness

28 December 2026 • Desktop source at `61b4043` • Windows x64

**Decision — hold public submission.** The desktop tests and web build pass. The first priority is making camera shutdown reliable when monitoring fails. Packaging, privacy disclosures and testing the installed app are still outstanding. This review covers the desktop app only. No Partner Center account or submission was inspected.

## What to fix first

| Priority | Finding and evidence | Acceptance test |
| --- | --- | --- |
| 1 | **Camera access can outlive detection.** In `desktop/src/hooks/useBlinkMonitor.ts`, a fatal model load or frame processing error stops detection. The stream belongs to `desktop/src/components/CameraPreview.tsx`, which can remain in its live state. This is a code finding. | Simulate a missing model and a detector exception after startup. Each must release all tracks, clear the tray camera state, stop tracking time, preserve a helpful error and allow a manual retry. Verify a delayed error from an old stream cannot stop a new one. |
| 2 | **Start with system has no effect.** Reproduced in the web preview by enabling the switch, visiting Dashboard and returning to Settings. It resets. `desktop/src/pages/Settings.tsx` stores only component state. No Windows startup registration was found. | Remove the switch for the first release or implement opt-in startup and verify it across sign-out and restart. Starting the app should leave the camera off until the user chooses monitoring. |
| 3 | **The privacy disclosure is incomplete.** No published policy URL was found in the project. The short summary in `desktop/README.md` omits distance history. `desktop/public/mediapipe/README.md` describes leaving Dashboard as ending a session, while `desktop/src/App.tsx` keeps it mounted. | Publish an accessible privacy policy and enter its URL in Partner Center. Link it in Settings, explain background behaviour before starting, and make the documentation match the installed app. Verify consent and deletion controls. |
| 4 | **Release identity is inconsistent.** The desktop manifests, lockfiles, Settings and Tauri configuration use `0.1.0`. Local tag `v0.1.3` also contains Tauri version `0.1.0`. The window title is lowercase, `desktop/index.html` retains template branding and `desktop/src-tauri/Cargo.toml` has placeholder author and description fields. The Windows icon still shows the Tauri graphic. | Choose a new version after checking published builds. Align the tag, manifests, installer metadata and in-app version, and fail CI on mismatches. Replace template assets and verify the icon in Start, the tray and installed apps. |

## Privacy and trust

Microsoft Store [policy 10.5.1](https://learn.microsoft.com/en-us/windows/apps/publish/store-policies) requires a privacy policy for Win32 apps even when processing stays on the device. Explain the following in ordinary language.

- The user starts camera access. The request disables audio. The reviewed monitoring code processes frames with a local model. No frame upload or video recording path was found in that code. Verify this with an installed offline run and a separate network observation before making public claims.
- Closing the main window can hide it to the tray while monitoring continues. Explain how to use **Stop camera** and **Quit**. Test Windows lock, sleep and wake separately. See `desktop/src-tauri/src/lib.rs` and `desktop/src-tauri/src/tray.rs`.
- Windows idle detection reads time since input. The reviewed code does not read typed content. See `desktop/src-tauri/src/activity.rs`.
- Local storage includes daily blink counts, tracking duration, distance tracking and close-viewing time, reminder text, preferences, cooldowns and camera-specific settings. No automatic expiry or in-app history deletion control was identified. See `desktop/src/lib/blinkHistory.ts`, `desktop/src/config/reminders.ts` and `desktop/src/App.tsx`.
- Explain retention, access, deletion and support contact details. Ask for explicit consent before storing sensitive health information if applicable under policy 10.5.5. Describe distance as an estimate. Avoid diagnostic claims and accuracy percentages without labelled evaluation data.

## Store packaging

**Recommended route — MSIX.** Keep the Tauri application and add a separate Store package job. Microsoft signs the Store package after certification. The existing GitHub workflows under `.github/workflows/desktop-*.yml` build and release a Windows NSIS installer. They do not create an MSIX or publish to Partner Center.

1. Check the publisher account and reserve the product name in Partner Center. Copy the actual package identity, publisher and display names into the manifest. Do not assume the Tauri identifier is the Store identity.
2. Package the release executable and required resources. Configure the full-trust desktop entry point, justify its capability for certification, and supply EyeGuard icons. Check WebView2 availability and camera access on a clean machine.
3. Validate a locally trusted test package, then check the Store delivery path with a private audience before public rollout. Test updates from an older package and coexistence with the older GitHub installer. Verify how local history and settings behave.

**Alternative EXE route.** Microsoft requires a signed, standalone installer with silent installation support. The generated NSIS script in `desktop/src-tauri/target/release/nsis/x64/installer.nsi` selects `downloadBootstrapper`, which can download WebView2 when missing. Resolve this dependency and verify fully offline installation before considering this route. Offline monitoring alone does not demonstrate offline installation.

## Evidence from this checkout

The checks used installed dependencies and local build tools. Node was 26.13.0 on this machine. Repeat with a clean install on the CI Node 22 environment for the release candidate.

| Check from `desktop/` | Result |
| --- | --- |
| `npm test` | 137 passed, zero failures or skips. |
| `npm run test:eval` | Evaluation TypeScript check and 28 tests passed. Those 28 are included in the 137. |
| `npm run build` | TypeScript and Vite production build passed. |
| `cargo check --offline --locked --manifest-path src-tauri/Cargo.toml` | Passed. Rust fell back to copying incremental files when hard linking was unavailable. |
| `npm run tauri -- build --bundles nsis --ci` | The Windows x64 release executable built successfully. The standard installer step failed locally. See the packaging notes below. |
| Model integrity | Built model SHA-256 matched `shared/models/face_landmarker.task.sha256`. Both shipped WASM binaries matched the installed MediaPipe Tasks Vision 0.10.32 binaries. |
| `tests/model-smoke.html` | A local browser loaded the CPU model and processed a blank frame without opening a webcam. |
| `tests/performance.html` | Four 240-frame trials using a blank 1280 × 720 input. Full processing made 240 and 240 calls. Adaptive processing made 88 and 87. |

Across the two adaptive trials the model ran 175 times versus 480, about **63.5% fewer model calls with no face visible**. This measures skipped work on synthetic input. It does not measure battery savings, real-world CPU reduction or blink accuracy.

### Packaging notes

The default build failed with Windows error 5 while extracting NSIS. Using Tauri's local tools directory generated the installer script, but the cached 32-bit compiler failed with Windows error 623. The retry also warned about a previously patched bundle marker. These are local build results. A clean Windows CI build still needs verification.

Running the cached 64-bit NSIS compiler against that generated script produced an **unsigned test installer**. NSIS warned about a legacy English fallback string. The current English string is present. The executable and test installer both returned `NotSigned` from `Get-AuthenticodeSignature`. Neither was installed or submitted.

| Output relative to `desktop/src-tauri/target/release/` | Result |
| --- | --- |
| `eyeguard.exe` | Fresh release executable, 13,356,032 bytes |
| `nsis/x64/nsis-output.exe` | Fresh manual test installer, 10,385,494 bytes |
| `bundle/nsis/eyeguard_0.1.0_x64-setup.exe` | Older installer dated 22 December. The audit did not refresh it. |

The manual build is diagnostic only. Do not distribute either installer as a Store release. Before release, also check how the vendored MediaPipe JavaScript loaders are produced. They differ from the package copies even after TypeScript reprinting. The smoke test passed and no functional mismatch was established.

## Release checks still needed

- [ ] Run the installed app as a standard user on a clean Windows machine. Verify first launch, permission denial and recovery, camera switching, unplugging, busy camera, and release of the webcam on Stop and Quit.
- [ ] Test tray restore, background monitoring, real reminder overlays, lock/unlock and sleep/wake. Confirm tracking gaps do not produce misleading reminders or inflate tracked time.
- [ ] Test offline first launch after installation, real blinks at different lighting levels, and distance estimates against measured distances. Record tracking coverage separately from detection accuracy.
- [ ] Verify a clear-history action, storage failure handling and data behaviour on upgrade and uninstall. Simulate blocked or full storage around settings and reminders.
- [ ] Set a restrictive [Tauri content security policy](https://v2.tauri.app/security/csp/) and test local WASM and IPC. The current CSP is null. Review unused opener permissions, the sample greet command and notification dependencies. Check dependency advisories and redistribution notices for bundled model and runtime files.
- [ ] Run the Windows App Certification Kit on the actual package. Prepare screenshots using consented or synthetic content, support details, a privacy URL and reviewer instructions for camera and tray features.

## Official packaging references

- [Microsoft Store readiness checklist](https://learn.microsoft.com/en-us/windows/apps/publish/store-readiness-checklist)
- [Packaging a desktop app manually](https://learn.microsoft.com/en-us/windows/msix/desktop/desktop-to-uwp-manual-conversion)
- [Signing options for Windows apps](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options)
- [MSI and EXE installer requirements](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msi/app-package-requirements)
- [Windows App Certification Kit](https://learn.microsoft.com/en-us/windows/uwp/debug-test-perf/windows-app-certification-kit)
