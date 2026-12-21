# Task 22: add a "Show tracking" debug overlay toggle (hand skeleton + all fingertips)

Context: PrintPiano (AR paper piano) detects hands with MediaPipe and draws fingertip dots ONLY when a fingertip maps (through the calibration homography) onto a key of the warped virtual keyboard. When calibration is slightly off, or the hand is over the paper but outside the calibrated quad, NOTHING is drawn and the user thinks detection is broken. The user wants a toolbar toggle that visualizes the raw tracking: for every detected hand, draw the full 21-landmark skeleton (connection lines + joint dots) and colored fingertip dots REGARDLESS of key mapping. When the toggle is off, keep the current behavior (dots only over keys).

Rules:
- ALL code, identifiers and comments in ENGLISH. UI strings via the i18n layer (EN + PT, default EN).
- Pure ESM, no build step, no new dependencies.
- Update exactly these files: `src/detection.js`, `src/main.js`, `index.html`, `src/i18n.js`. Do not touch other files.
- Keep every existing behavior intact (video-source mode from the previous task, calibration, audio, i18n helpers, tests' public API of detection.js).
- Output format: for each file, one fenced block whose info string is the file path (```src/detection.js ... ```). Output the COMPLETE new content of each of the four files.

## 1) src/detection.js

Add ONE new export (keep everything else byte-identical in behavior):

```js
/** MediaPipe Hands 21-landmark skeleton connections (pairs of landmark indices). */
export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],          // thumb
  [0, 5], [5, 6], [6, 7], [7, 8],          // index
  [5, 9], [9, 10], [10, 11], [11, 12],     // middle
  [9, 13], [13, 14], [14, 15], [15, 16],   // ring
  [13, 17], [17, 18], [18, 19], [19, 20],  // pinky
  [0, 17],                                 // palm
];
```

## 2) index.html

In the toolbar, AFTER the source/file/sample controls and BEFORE the sensitivity label, add:

```html
<label class="tracking-label" for="toggle-tracking">
  <input id="toggle-tracking" type="checkbox" checked>
  <span data-i18n="trackingLabel">Show tracking</span>
</label>
```

Checked by default (the user wants to SEE the tracking). Keep everything else unchanged.

## 3) src/main.js

- Import `HAND_CONNECTIONS` from './detection.js' (add to the existing import list).
- DOM ref (guarded): `const trackingToggle = document.getElementById('toggle-tracking');`
- `processHands(...)`: currently it computes `pts = toScreen(landmarks, ...)` per hand but only pushes fingertip dots when a key is found. Change it so it ALSO collects, for every hand, the full mapped landmark array: build `const screenHands = [];` and push `{ label, pts }` for each processed hand; return it as part of the result: `return { dots, sounding, screenHands };` (update the JSDoc accordingly). The existing `dots` behavior stays exactly as is.
- New drawing helper `drawHandOverlay(screenHands)`:
  - For each hand: for every pair in HAND_CONNECTIONS, if both landmark indices exist in `pts`, stroke a line between them: `strokeStyle 'rgba(0,229,255,0.9)'`, `lineWidth 2`.
  - Then draw a small dot (radius 3, fill '#ffffff', thin dark stroke) at EVERY landmark point.
  - Then draw the five fingertip dots (indices from FINGERS) with radius 7 using FINGER_COLORS per finger — ALWAYS when the overlay is on, even if the finger is not over a key.
- In `frame()`: after `drawWarpedKeyboard(sounding)`, do:
  - If `trackingToggle && trackingToggle.checked` → `drawHandOverlay(screenHands)` (and skip the old `drawFingertips(dots)` call).
  - Else → keep the current `drawFingertips(dots)` call.
  - Destructure `screenHands` from the processHands result.
- No changes to calibration, start/stop, source-mode logic, or i18n wiring.

## 4) src/i18n.js

Add to BOTH en and pt (same key set; keep all helpers and existing keys EXACTLY):

- `trackingLabel`: "Show tracking" / "Exibir rastreamento"

## Current files

<<<FILE src/detection.js>>>

<<<FILE src/main.js>>>

<<<FILE index.html>>>

<<<FILE src/i18n.js>>>