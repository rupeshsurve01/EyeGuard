# BlinkSentry evaluation

Phase 3 runs the desktop blink detector on one local recording at a time. It shares
the app's CPU model, eye landmarks, low-light handling, FaceSearch and BlinkCounter.
It uses a fresh, uncalibrated detector on each run, even if the manifest references a
calibration clip. The evaluator does not start a webcam, issue reminders or update history.

## Evaluate a recording

Run `npm.cmd run eval:blink` from `desktop/`. The evaluator opens automatically.
It starts on port 1430 and tries the next available port if that one is busy.
To open it manually, append `evals/` to the Local URL printed in the terminal
(for example, `http://127.0.0.1:1430/evals/`). Use a recent version of Edge or Chrome.
Use a private browser profile without extensions that can read the page. The browser
reads the files you select. Video frames never need to go to the development server.

1. Choose one seekable video with a known, constant frame rate. Try H.264 MP4 or VP8 WebM.
   Use a simple filename like `normal-01.mp4` with no spaces. Set a unique clip ID,
   the recording's actual FPS, lighting and glasses. The form defaults to participant
   P01 and camera C01. For additional participants or cameras use a prepared manifest.
2. To reuse existing labels, select the JSON manifest after the recording. The tool
   requires exactly one matching filename in the manifest and checks the duration
   within one frame or 5 ms, whichever is larger. Verify the recording yourself.
   Imported labels are read-only. To start over, select the recording again.
3. For a new clip, pause and use **Previous frame** and **Next frame** to find the
   first closing frame. Choose **Mark closing**, then **Mark reopening** at the first
   frame back to the usual open position. Check the list and remove any mistakes.
   Label the whole clip before seeing predictions. Only confirm zero if you reviewed
   the entire recording and saw no blinks.
4. Confirm the review and **Save labels**. Store the JSON privately beside your clip.
   The page keeps unsaved edits in memory only. Switching recordings clears them.
5. Select **Evaluate blinks**. Default threshold is 0.55, with a matching window of
   ±150 ms. Wait for completion. Stop cancels the run without scoring partial results.
   Inspect misses and extra counts by selecting their timestamps. Save the result
   JSON privately. It includes the sample labels and recording path, without video.
   Close the tab and press Ctrl+C in the terminal when finished.

### Compare low-light noise reduction

Use a dim development recording with reviewed labels. Run it once with
**Reduce low-light noise** off, save the results, then enable the option and
repeat with the same labels, threshold and tolerance. Check the number of
filtered frames first. If it is zero, the extra filter never ran. Otherwise,
compare missed blinks, extra counts, F1 and usable frames. Check live FPS
separately because replay waits for each frame.

### Replay limitations

The player seeks through nominal frame positions while paused and uses decoded
presentation timestamps relative to the first frame. It counts repeated timestamps
once, checks for large gaps and shows the number of distinct frames. The nominal
frame grid cannot guarantee all frames on variable-rate recordings. An incorrect
FPS, especially one lower than the actual FPS, can skip blinks without a warning.
Use original constant-rate clips and investigate irregular timing before quoting
results. A low usable-frame count may indicate darkness, missing faces or tracking
loss. Missed labels still count even when tracking fails. This measures the detector
on recorded frames, not the camera's throughput or end-to-end notification delay.

## First recording

1. Create a private, non-synced folder outside the repository, for example
   `E:\EyeGuard-recordings\development`. Never put recordings in `public`.
   Get informed consent from anyone recorded. Avoid audio, names and other people in view.
2. Record yourself working normally for about 60 seconds with both eyes visible.
   Use the laptop camera. Save the file as `development/normal-01.mp4`.
   Later, record separate clips for quick blinks, dim light, greater distance and head movement.
3. Check the actual duration and frame rate. Review the entire clip frame by frame in a
   local player, without looking at BlinkSentry's predictions. Use the video clock in milliseconds
   from the first frame. Mark the first frame of closing as `startMs` and the first frame
   back to the usual open position as `endMs`. Use presentation times for variable frame rates.
4. Count a visible bilateral close and reopen once. Exclude winks and deliberate prolonged
   eye rests from blink labels. Tag these scenarios in `conditions`. Set a consistent policy
   for partial closures before scoring. If a blink cannot be judged, trim or split the clip
   before labelling, or omit the blink track for that clip. Review ambiguous events twice.
5. If preparing labels outside the tool, save a UTF-8 `manifest.json` beside the development folder. Start from the template below.
   Replace all nulls with actual measurements and labels. Add one entry per recording.
   Never copy detector output into the reference labels.

## Manifest template

The null placeholders intentionally fail validation until filled. Use anonymous IDs.

```json
{
  "schemaVersion": 1,
  "datasetVersion": "pilot-v1",
  "samples": [
    {
      "id": "normal-01",
      "participantId": "P01",
      "cameraId": "C01",
      "split": "development",
      "role": "evaluation",
      "video": "development/normal-01.mp4",
      "durationMs": null,
      "fps": null,
      "lighting": "normal",
      "glasses": null,
      "conditions": ["natural"],
      "blinks": [{ "startMs": null, "endMs": null }]
    }
  ]
}
```

- Use relative paths with forward slashes, simple file names and no spaces. Use
  `low`, `normal`, `bright` or `mixed` for lighting, and true or false for glasses.
- Each label track must be ordered, non-overlapping and within the video.
  `"blinks": []` means a human reviewed the whole clip and saw no blinks.
  An omitted track means unmeasured. Each evaluation clip needs at least one reviewed track.
- Optional `distances` and `presence` arrays use the same start and end fields. Add
  `cm` for each measured eye-to-camera distance or `present` for each presence interval.
  End times are exclusive. Leave gaps for unknown periods. Looking away while still in
  view counts as present. Include `horizontalFovDeg` if known for the recorded camera mode.
- Use a separate clip with role `calibration` for personalisation. Reference its ID in
  an evaluation clip's `calibrationId`. Use the same participant, camera and split.
  Omit this field for the default configuration.
- Reserve `held-out` clips before tuning. Keep both splits in one manifest to check for
  duplicate paths. Never reuse the same recording under another name. Change the dataset
  version when clips or labels change. Do not tune thresholds using held-out results.

## Run from the desktop folder

Use Node 22.18 or newer. No additional packages are needed.

```powershell
npm.cmd run eval:validate -- "E:\EyeGuard-recordings\manifest.json"
npm.cmd run test:eval
npm.cmd test
```

Validation checks the JSON structure and labels only. It cannot verify video contents,
duration, consent or annotation quality. The tests use synthetic inputs, including simulated
eye closure scores passed through the production BlinkCounter. They establish no accuracy
baseline. Git ignores the local datasets, annotations, private and reports directories
under evals. Keep all private data outside the repo even with these safeguards.

## Scoring

`scoreBlink` accepts a validated evaluation sample and a sorted array of detection
timestamps in milliseconds. It matches reopenings within an inclusive ±150 ms by
default. Pass a third argument to change the tolerance. Fix it before running a comparison.
Each event can match once. The algorithm maximises matches, then minimises total absolute
time differences. Unmatched detections are false positives and unmatched labels are misses.

Count error is detected minus labelled. Rates use the entire clip duration, including
any absences. Timing bias is the mean detected time minus labelled reopening time for
matched pairs only. It measures video timing offset, not hardware processing speed.
Undefined ratios and missing measurements return null. The targets in
`config/thresholds.ts` are provisional goals. Report measured coverage alongside errors.
