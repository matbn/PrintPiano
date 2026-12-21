# Task 18: paper calibration module (4-corner collection) + node tests

Context: the app shows a top-down camera feed of a printed piano keyboard on paper (or on a non-touch screen). The user must click the 4 corners of the printed keyboard in the video, in order: top-left, top-right, bottom-right, bottom-left. The collected canvas points will later be used to build a homography to the keyboard image space (807 x 156).

Create two files. All code, identifiers and comments in English. Pure ESM, no DOM at import time.

## 1) src/calibration.js

UI-agnostic collector. The main loop (main.js) renders the markers and instructions; this module only stores points in canvas backing-store pixels.

Exports:

- `CORNER_ORDER = ['tl', 'tr', 'br', 'bl']` (top-left, top-right, bottom-right, bottom-left).
- `class PaperCalibration`:
  - `constructor({ canvasW, canvasH, onComplete })` — `onComplete(points)` is called once with the 4 collected `{x, y}` canvas points (in CORNER_ORDER) when the fourth click arrives.
  - `get state()` -> `'idle' | 'collecting' | 'done'`.
  - `get points()` -> array of collected points so far (possibly partial, never mutated in place).
  - `begin()` — clear points, state -> `'collecting'`.
  - `reset()` — clear points, state -> `'idle'`.
  - `click(clientX, clientY, rect)` — `rect` is a DOMRect-like object `{left, top, width, height}` of the canvas element in CSS pixels. Convert client coordinates to canvas backing pixels: `px = (clientX - rect.left) * (canvasW / rect.width)`, same for y. Only store while state is `'collecting'`. When the 4th point is stored: state -> `'done'`, call `onComplete(points)` with a copy.
  - `nextCorner()` -> the corner name currently being collected (from CORNER_ORDER) or `null` when idle/done.

Do NOT import anything from other modules (keep it standalone and testable).

## 2) tools/test_calibration.mjs

Node test (import `../src/calibration.js`). Print `OK (<n> checks)` counting assertions; on first failure print `FAILED: <msg>` and exit 1.

Checks:
1. New instance: state 'idle', points empty, nextCorner null.
2. begin(): state 'collecting', nextCorner 'tl'.
3. Scale conversion: canvas 1600x1200 backing, rect {left: 10, top: 20, width: 800, height: 600} (CSS 2x smaller than backing). click(10 + 400, 20 + 300, rect) must store {x: 800, y: 600} (client delta 400x300 CSS px -> 800x600 backing px). nextCorner 'tr'.
4. Clicks while idle are ignored.
5. Complete 4 clicks: after the 4th, state 'done', onComplete called once with the 4 points in order, nextCorner null.
6. reset() back to idle with empty points.
7. points getter returns a copy (mutating it does not affect internal state).

Respond ONLY with the two files, each in a code block with header:

```src/calibration.js
...
```

```tools/test_calibration.mjs
...
```