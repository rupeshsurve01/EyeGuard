# EyeGuard face model

Both apps use Google's MediaPipe Face Landmarker float16 model, version 1.
The repository contains one source file, `face_landmarker.task`, and its SHA-256
checksum. Each app contains its own offline copy after it builds.

[Original model](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task)

The desktop Vite configs run `desktop/scripts/stage-model.mjs`. Android runs
the Gradle task `stage<Variant>Model` before merging each variant's assets.
Both verify the checksum before staging the file. Desktop WASM and Android
native libraries belong to their own apps.

For an intentional model upgrade, review its source and redistribution terms,
replace the file, update the checksum and record the new version here. Restart
development servers and test both clients. Never commit generated copies.
