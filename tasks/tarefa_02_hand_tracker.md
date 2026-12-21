# Task 2: src/hand_tracker.js — MediaPipe HandLandmarker wrapper

Write the file `src/hand_tracker.js` (ESM, no dependencies beyond the vendor)
that wraps MediaPipe Tasks Vision to detect hands.

## Context
- The bundle is at `../vendor/mediapipe/vision_bundle.mjs` (relative to
  `src/`), importable as
  `import ... from '../vendor/mediapipe/vision_bundle.mjs'`.
  The bundle is ESM and exports classes like `HandLandmarker`,
  `FilesetResolver`, `DrawingUtils` (check the exact names in the file; in
  general: `FilesetResolver.forVisionTasks(basePath)` and
  `HandLandmarker.createFromOptions`).
- The WASM runtime is at `../vendor/mediapipe/wasm/` (files
  `vision_wasm_internal.js` and `vision_wasm_internal.wasm`).
- The model is at `../vendor/models/hand_landmarker.task`.
- Bundle API (overview, confirm in the code):
  - `FilesetResolver.forVisionTasks(basePath)` -> fileset with
    `wasmLoaderPath`/`wasmBinaryPath` derived from basePath.
  - `HandLandmarker.createFromOptions(fileset, options)` with options:
    `{ baseOptions: { modelAssetBuffer: Uint8Array }, numHands: 2,
       runningMode: 'VIDEO', minHandDetectionConfidence, minTrackingConfidence }`
    (if `modelAssetBuffer` doesn't exist, use `modelAssetPath` with a URL).
  - `landmarker.detectForVideo(video, timestampMs)` ->
    `{ landmarks: [ [ {x,y,z}, x21 ], ... ], worldLandmarks, handedness }`
    (landmarks normalized 0..1 relative to the video).
  - Landmark indices: 0=wrist; 4=thumb tip; 8=index;
    12=middle; 16=ring; 20=pinky. `handedness[i][0].categoryName`
    ('Left'/'Right') and `handedness[i][0].score`.

## Specification
Export the class `HandTracker`:

- `constructor(videoEl)` — stores the reference to the `<video>`.
- `async init()` — loads the model:
  - fetches the `.task` with `fetch('../vendor/models/hand_landmarker.task')`
    and converts it to `ArrayBuffer`/`Uint8Array`;
  - creates the fileset with
    `FilesetResolver.forVisionTasks('../vendor/mediapipe/wasm')`
    (relative path — the app is served over http://localhost);
  - `createFromOptions` with `numHands: 2`, `runningMode: 'VIDEO'`,
    `minHandDetectionConfidence: 0.5`, `minHandTrackingConfidence: 0.5`,
    `minHandPresenceConfidence: 0.5`.
- `detect(timestampMs) -> array of hands`, each hand:
  `{ landmarks: [{x,y},...21], handedness: 'Left'|'Right', score }`
  with normalized coordinates 0..1. Use `detectForVideo(this.video, ts)`.
  If no hand is detected, return `[]`.
- `close()` — releases resources (`landmarker.close()` if it exists).

## Rules
- Pure JavaScript, ESM, comments in Portuguese.
- Handle errors in a simple way (throw with a clear message).
- Don't use DrawingUtils (the UI will draw the points on its own canvas).

Respond ONLY with the file in a code block:

