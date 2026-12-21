# Task 21: add a video-file ingestion mode (camera OR video file as the frame source)

Context: PrintPiano is an AR paper-piano web app. `src/main.js` drives a render loop: a hidden `<video id="cam">` element is the frame source (currently only a webcam stream via getUserMedia), drawn onto `<canvas id="scene">` with a warped virtual keyboard overlay; MediaPipe hands are detected from the same video element. The user wants a second source mode: play a local video FILE (e.g. a recording of hands over a printed keyboard) instead of the webcam, so the whole pipeline (calibration, homography, detection, sound) can be tested without a camera. A sample video is bundled at `assets/hands_demo.mp4` (served by the static server as `/assets/hands_demo.mp4`).

Rules:
- ALL code, identifiers and comments in ENGLISH. UI strings go through the i18n layer with EN and PT variants (default EN).
- Pure ESM, no build step, no new dependencies.
- Update exactly these three files: `index.html`, `src/main.js`, `src/i18n.js`. Do not touch other files.
- Keep every existing behavior intact (camera mode, calibration flow, i18n helpers, status flow).
- Output format: for each file, one fenced block whose info string is the file path, e.g. ```index.html ... ```. Output the COMPLETE new content of each of the three files.

## 1) index.html

In the toolbar (`.toolbar` section), BEFORE the sensitivity label, add:

- A source selector label: `<span data-i18n="sourceLabel">Source</span>` + `<select id="source-select">` with two options: `<option value="camera" data-i18n="sourceCamera" selected>Camera</option>` and `<option value="video" data-i18n="sourceVideoFile">Video file</option>`.
- A file-picker label, hidden by default (`hidden` attribute): `<label class="file-label" id="video-file-label" hidden>` containing `<span data-i18n="videoFileLabel">Video file</span>` and `<input id="video-file" type="file" accept="video/*">`.
- A sample button, hidden by default (`hidden` attribute): `<button id="btn-sample" type="button" class="btn" data-i18n="btnSample" data-i18n-attr="title:btnSample">Load sample video</button>`.

Keep everything else in index.html unchanged.

## 2) src/main.js

Add a video-file source mode alongside the camera mode:

- New module state: `let sourceMode = 'camera';` (values: 'camera' | 'video') and `let videoUrl = null;` (object URL from a picked file, or the bundled sample path `'assets/hands_demo.mp4'`).
- DOM refs (guarded): `sourceSelect` (#source-select), `videoFileInput` (#video-file), `videoFileLabel` (#video-file-label), `btnSample` (#btn-sample).
- Helper `setSourceUi()`: shows/hides `#video-file-label` and `#btn-sample` (toggle the `hidden` attribute) according to `sourceMode`.
- Helper `bindVideoSource()`: for video mode — `video.loop = true; video.srcObject = null; video.removeAttribute('src')` is NOT needed; instead: set `video.src = videoUrl`, call `video.load()` if needed, then `await video.play()`. (Set `video.srcObject = null` first so the file wins over any camera stream.)
- Helper `bindCameraSource()`: the current getUserMedia path (secure-context guard + getUserMedia + `video.srcObject = stream` + `video.play()`). When binding the camera, first do `video.loop = false;` and clear any file source: `video.srcObject = stream` (and if `video.src` was set from a previous file run, remove it: `video.removeAttribute('src')` before assigning srcObject, then play).
- `start()` becomes source-aware:
  - If `sourceMode === 'video'`: require `videoUrl` — if none, `setStatus('statusNeedVideo')` and return (do NOT disable the Start button). Otherwise: `await synth.resume()`, `bindVideoSource()`, create+init the tracker exactly as today, reset per-run state, `running = true`, `appState = 'ready'`, enable Calibrate, `setStatus('statusVideoReady')`, start the RAF loop. NO secure-context guard and NO getUserMedia in this branch.
  - If `sourceMode === 'camera'`: keep the current behavior EXACTLY (secure-context guard first, statusStarting, camera binding, tracker init, statusNeedCalibration...).
- `stop()` becomes source-aware: in video mode call `video.pause()` (keep the src so restart is instant) and do NOT stop any stream; in camera mode keep the current stream cleanup (`video.srcObject = null`). Everything else (releaseAllNotes, tracker close, state reset, UI buttons) unchanged for both modes.
- Events:
  - `sourceSelect` change: `sourceMode = sourceSelect.value`; `setSourceUi()`; if `running`, re-bind the active source immediately (video: `bindVideoSource()`; camera: re-run the camera binding without restarting the tracker — simplest: call the same binding code path used by start for the media only; if that is awkward, just stop the run and require Start again — your choice, but keep it simple and correct). Also reset H/invH/calibration when the source changes while running (the geometry is per-source).
  - `videoFileInput` change: if a file was picked, revoke the previous object URL if it was one (`URL.revokeObjectURL(videoUrl)`), set `videoUrl = URL.createObjectURL(file)`, ensure `sourceMode = 'video'` + `sourceSelect.value = 'video'` + `setSourceUi()`; if `running`, re-bind and play, and reset H/invH/calibration (new geometry).
  - `btnSample` click: `videoUrl = 'assets/hands_demo.mp4'`; ensure video mode UI (`sourceMode='video'`, select value, `setSourceUi()`); if `running`, re-bind and play + reset H/invH/calibration; otherwise just enable Start (the user clicks Start).
- Keep the canvas click calibration handler, slider handler, resize handler and language handler untouched.

## 3) src/i18n.js

Add these keys to BOTH `en` and `pt` (same key set in both; keep every helper function and existing key EXACTLY as is):

- `sourceLabel`: "Source" / "Fonte"
- `sourceCamera`: "Camera" / "Câmera"
- `sourceVideoFile`: "Video file" / "Arquivo de vídeo"
- `videoFileLabel`: "Pick video" / "Escolher vídeo"
- `btnSample`: "Load sample video" / "Carregar vídeo de exemplo"
- `statusNeedVideo`: "Select a video file or load the sample video first." / "Escolha um arquivo de vídeo ou carregue o vídeo de exemplo primeiro."
- `statusVideoReady`: "Video running. Click Calibrate to start." / "Vídeo ativo. Clique em Calibrar para começar."

## Current files

<<<FILE index.html>>>

<<<FILE src/main.js>>>

<<<FILE src/i18n.js>>>