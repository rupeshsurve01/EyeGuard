# Application boundaries

Each application owns its UI, camera lifecycle, notification policy, storage,
dependencies, tests and version. A checkout of one client needs only that
client's folder and `shared/models/` to build. Run root convenience commands
only when using the full checkout.

## Shared model

The common model produces facial landmarks and blendshape scores. Desktop
uses a WebAssembly runtime. Android uses native MediaPipe libraries. Each
build verifies the same model bytes and bundles them locally.

The blink counters are separate implementations. They can produce different
results, especially for head movement and weak or very brief blinks. For new
platforms, first compare both implementations on the same labelled data.
Share fixtures with timestamps, signals and expected events before deciding
whether a common compiled detection library is worthwhile. Keep raw recordings
outside this repository.

## Adding platforms

**macOS** can reuse the React and Tauri app in `desktop/`. Windows packaging
lives in `desktop/src-tauri/tauri.windows.conf.json`. Add macOS packaging and
camera usage descriptions separately. Implement and test idle detection, tray
behaviour, reminders and camera permissions on macOS. Add a macOS runner,
signing and notarisation before shipping.

**iOS** can use a sibling `ios/` project with its own app identifier, camera
lifecycle, Xcode tests and distribution workflow. Begin with a visible,
user-started monitoring session. Validate the iOS camera lifecycle independently
before promising monitoring while other apps are open.

When adding a client, include its path and any shared inputs in its CI filters.
Publish a new platform package only from its own release workflow.
