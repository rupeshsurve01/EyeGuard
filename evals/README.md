# EyeGuard evaluation

Phase 2 checks manual labels and scores lists of detected blink times. It runs separately
from the app. It does not yet decode video, open a webcam or run MediaPipe on recordings.

## First recording

1. Create a private, non-synced folder outside the repository, for example
   `E:\EyeGuard-recordings\development`. Never put recordings in `public`.
   Get informed consent from anyone recorded. Avoid audio, names and other people in view.
2. Record yourself working normally for about 60 seconds with both eyes visible.
   Use the laptop camera. Save the file as `development/normal-01.mp4`.
   Later, record separate clips for quick blinks, dim light, greater distance and head movement.
3. Check the actual duration and frame rate. Review the entire clip frame by frame in a
   local player, without looking at EyeGuard's predictions. Use the video clock in milliseconds
   from the first frame. Mark the first frame of closing as `startMs` and the first frame
   back to the usual open position as `endMs`. Use presentation times for variable frame rates.
4. Count a visible bilateral close and reopen once. Exclude winks and deliberate prolonged
   eye rests from blink labels. Tag these scenarios in `conditions`. Set a consistent policy
   for partial closures before scoring. If a blink cannot be judged, trim or split the clip
   before labelling, or omit the blink track for that clip. Review ambiguous events twice.
5. Save a UTF-8 `manifest.json` beside the development folder. Start from the template below.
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

## Run from the project root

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
