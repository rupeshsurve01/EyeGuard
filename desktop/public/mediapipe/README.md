# Local MediaPipe assets

The application loads these files locally. Camera frames are processed in the
webview and are never sent to a server by the blink monitor.

- SDK and WASM runtime version 0.10.32, from @mediapipe/tasks-vision (Apache-2.0).
- Face Landmarker model from Google, float16, version 1.
- Model source https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task
- SDK documentation https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker/web_js

Keep the WASM files in sync with the installed SDK when upgrading. Copy the four
files in node_modules/@mediapipe/tasks-vision/wasm into this wasm directory.

The camera requests 720p at 60 fps. The displayed processed fps counts frames
analysed in the last second. A blink entirely between frames can be missed.

The counter measures closure duration using video timestamps. The rolling
minute uses elapsed app time. Diagnostics show the largest interval between
analysed frames over five seconds and the most recent detection event.
A blink entirely between frames cannot be diagnosed from these readings.

The counter pairs eye closure scores up to 65 ms apart. It also compares each
eye's opening to its recent upper quartile over three seconds, after ten samples.
A substantial drop in both gaps with weaker scores can trigger a closure.
A smaller drop can qualify when both scores also rise above their recent
median by a sensitivity-dependent margin. This can introduce false counts
during squinting. Compare misses and extra counts during live testing.
Reopening completes the blink. Minimum duration is 25 ms, or 12 ms with strong bilateral scores or
landmark support. The maximum is 650 ms. Tracking loss clears calibration.
The displayed peak is the strongest simultaneous score for both eyes over
two seconds. All thresholds are provisional. Compare with manual counts.
Stopping, switching cameras or locking Windows clears the live session.
Navigating away from Dashboard keeps monitoring active.
The displayed last-minute count covers a rolling 60 seconds of wall time and
includes only detected blinks. Missing faces and background pauses may lower it.

Run the counter tests with node --test tests/blinkCounter.test.mjs.
