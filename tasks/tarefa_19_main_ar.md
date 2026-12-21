# Task 19: rewrite src/main.js for the AR (paper piano) flow

Context: the app now targets a "paper piano" setup. A top-down webcam shows a printed piano keyboard on paper (or on a non-touch screen). The user plays by touching the paper with their fingers. The computer screen shows the camera feed with a virtual keyboard overlaid (warped onto the paper via a homography), highlighting pressed keys and showing note names, plus sound via Web Audio. No AR headset, no mirroring.

Rewrite `src/main.js` completely. Pure ESM, English code/comments, no frameworks. Reuse the existing modules; do NOT modify them.

## Existing APIs you must use (do not reimplement)

- `./hand_tracker.js`: `HandTracker` class. `await tracker.init()` loads MediaPipe; `tracker.detectForVideo(video, timestampMs)` returns `{landmarks, handedness, score} | null` per call (check the current main.js below for the exact usage pattern, including how it loops).
- `./detection.js`:
  - `fitCover(videoW, videoH, canvasW, canvasH)` -> `{scale, drawW, drawH, offX, offY}`.
  - `toScreen(landmarks, videoW, videoH, canvasW, canvasH, mirrored)` -> array of 21 `{x, y}` in canvas backing pixels. Pass `mirrored = false`.
  - `FINGERS = {thumb:4, index:8, middle:12, ring:16, pinky:20}`, `FINGER_ORDER`.
  - `createKeyDebouncer(holdMs)` -> `(current, previous, now) => {fingers, primary}` with per-finger stabilization.
- `./piano_map.js`: `KEYBOARD = {width: 807, height: 156}`, `buildLayout()` -> `{width, height, whiteW, white: [{index, midi, note, x, y, w, h}], black: [{midi, note, x, y, w, h}]}`, `keyAt(layout, x, y)` -> `{midi, note, type} | null`, `midiToNote(midi)`.
- `./audio.js`: `PianoSynth` — same calls the current main.js uses (lazy context resume, noteOn/noteOff, MAX_VOICES).
- `./homography.js` (new, attached below): `computeHomography(src4, dst4)`, `applyH(H, x, y) -> {x, y}`, `invertH(H)`.
- `./calibration.js` (new, attached below): `PaperCalibration` class with `begin()`, `reset()`, `click(clientX, clientY, rect)`, `state`, `points`, `nextCorner()`, and `onComplete(points)` callback. Corner order tl, tr, br, bl.
- `./i18n.js`: `t(key, params)`, `initI18n()`, `setLang`, `getLang`; DOM auto-translation via `data-i18n` attributes is done by `initI18n/applyToDom`.

## Required behavior

State machine: `idle` (camera off) -> `start camera` -> `calibrating` (only after the user presses the Calibrate button) -> `playing` (after 4 corners collected).

1. Canvas `#scene` fills its CSS box; on resize (and at start) set `canvas.width/height` to the element's clientWidth/clientHeight (times devicePixelRatio is optional — keep it simple: 1:1 with client size). Video `#cam` stays hidden.
2. Start (`#btn-start`): resume synth, `getUserMedia({video: {width: 1280, height: 720}})` as before, `tracker.init()`, load piano image not needed anymore (the overlay is drawn as polygons, not the image), start the rAF loop, state `calibrating` prompt: show status text `t('statusNeedCalibration')` and enable the `#btn-calibrate` button. Video is drawn every frame with object-fit cover, NOT mirrored.
3. Calibrate (`#btn-calibrate`): `calibration.begin()`, state `calibrating`, status `t('statusCalibrating')` (the instruction text). Canvas click handler: while state is `calibrating`, call `calibration.click(e.clientX, e.clientY, canvas.getBoundingClientRect())`. On `onComplete(points)`: build `H = computeHomography(points, [{x:0,y:0},{x:807,y:0},{x:807,y:156},{x:0,y:156}])` and `invH = invertH(H)`; if it throws, set status `t('statusError', {message})` and stay in calibration (call `calibration.reset()` then `begin()` again). State `playing`; status `t('statusPlaying')`. While calibrating, draw on the canvas: the video, plus a numbered circle marker (1..4) at each collected point, and a pulsing/highlighted marker for the next expected corner position? (We don't know its position — just show the collected markers and the instruction in the status.)
4. Playing, every frame:
   - Draw video (cover, unmirrored).
   - Detect hands (same pattern as current main.js).
   - For each hand: `pts = toScreen(landmarks, videoW, videoH, canvasW, canvasH, false)`; for each finger in FINGER_ORDER: `p = pts[FINGERS[name]]`; `kbd = applyH(H, p.x, p.y)`; `key = (finite && kbd inside 0..807/0..156) ? keyAt(layout, kbd.x, kbd.y) : null`. Build reading `{fingers, primary: fingers.index}` and run the per-hand debouncer (one debouncer per hand, stored in a Map keyed by a stable hand id, e.g. handedness label + index; remove entries for hands not seen for > 1s). Compare stable vs previous stable per finger: on change, `noteOff(prevMidi)` and `noteOn(newMidi)` when not null; update the per-hand previous map. On hand loss (not seen for > 1s), noteOff all its sounding notes.
   - Overlay the virtual keyboard warped onto the paper: for every key rect in `layout.white` then `layout.black`, compute the 4 corners in keyboard space, map with `applyH(invH, ...)` to canvas pixels, and fill the quad: white keys `rgba(255,255,255,0.28)` with `rgba(0,0,0,0.55)` 1px stroke; black keys `rgba(0,0,0,0.5)` with same stroke. Pressed keys (currently sounding from any finger): fill `rgba(255,140,0,0.8)` and draw the note name (`key.note`) at the quad centroid, font `12px sans-serif`, white with a dark shadow for readability.
   - Draw fingertip dots (small circles, one per detected finger that maps to a key) so the user sees the tracking.
   - Update `#now-playing` with the list of sounding notes (or `t('nowPlayingNone')` when empty), same as current main.js.
5. Sensitivity slider `#sens` (0..1) -> holdMs = 40 + (1 - value) * 120, applied to all debouncers (recreate debouncers on change, same as current main.js).
6. Stop (`#btn-stop`): cancel rAF, stop all tracks, close nothing else, reset calibration and homography, state `idle`, status `t('statusCameraOff')`, noteOff everything.
7. Recalibrate: `#btn-calibrate` also works during `playing` (re-collect corners, rebuild H).
8. i18n: use only these keys (they will be added to src/i18n.js by task 20): `statusNeedCalibration`, `statusCalibrating`, `statusPlaying`, `statusCameraOff`, `statusStarting`, `statusError`, `nowPlayingNone`, plus existing ones you keep if relevant. Keep `languagechange` handling: store the current status as `{key, params}` and re-apply `t()` on the event so the status updates when the language changes.
9. Keep the existing DOM ids: `#scene`, `#cam`, `#btn-start`, `#btn-stop`, `#btn-calibrate` (new), `#sens`, `#status`, `#now-playing`, `#lang-select`. Guard every `querySelector` result.

Respond ONLY with the rewritten file in a code block with header:

```src/main.js
...
```

Current files for reference:

<<<FILE src/main.js>>>

<<<FILE src/homography.js>>>

<<<FILE src/calibration.js>>>