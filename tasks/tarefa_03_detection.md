# Task 3: src/detection.js — map fingers -> keys

Write the file `src/detection.js` (ESM, no dependencies) that converts hand
landmarks into piano keys.

## Context
- `hand_tracker.js` delivers hands with normalized `landmarks` (0..1) in the
  video space. The video is mirrored horizontally (mirror effect) so that the
  movement of the right hand to the right of the screen looks natural.
- `piano_map.js` exports `keyAt(layout, x, y) -> { midi, note, type } | null`
  where (x, y) are in pixels of the `piano.png` image space
  (807 x 156).

## Specification
Export:

1. `FINGERS` — object with the landmark indices:
   `{ thumb: 4, index: 8, middle: 12, ring: 16, pinky: 20 }`.
2. `toScreen(landmarks, videoW, videoH, canvasW, canvasH, mirrored=true)` —
   converts an array of 21 normalized points (0..1) into pixel coordinates of
   the canvas where the video is displayed with `object-fit: cover` (fills the
   canvas, cropping the excess). If `mirrored`, mirror x (`x = 1 - x`). Return
   an array of `{x, y}` in pixels.
3. `toKeyboardSpace(screenX, screenY, imgRect)` — converts canvas pixel
   coordinates into pixel coordinates of the piano image, given
   `imgRect = { x, y, w, h }` (position of the piano image drawn on the
   canvas). Returns `{ x, y }` or `{ x: NaN, y: NaN }` if outside.
4. `handToKeys(hand, layout, imgRect, opts)` — for a detected hand:
   - converts landmarks to canvas space (`toScreen`);
   - for each finger (thumb, index, middle, ring, pinky) converts to key
     space (`toKeyboardSpace`) and calls `keyAt`;
   - returns `{ fingers: { thumb: key|null, index: key|null, ... },
               primary: key|null }` where `primary` is the index finger's key
     (main touching finger); if the index finger isn't over the keyboard,
     `primary` is null.
   - `key` is `{ midi, note, type }` or null.
5. `debounceKeys(keys, prev, holdMs=80)` — simple utility: given the current
   reading `{ fingers, primary }` and the previous one, returns the "stable"
   reading (doesn't change if the same key was already read less than
   `holdMs` ago; implement it with a timestamp passed in opts or by keeping
   internal state). If you prefer internal state, keep a state object per
   finger.

## Rules
- Pure JavaScript, ESM, comments in Portuguese.
- Pure functions when possible (toScreen/toKeyboardSpace/handToKeys).
- Also write `tools/test_detection.mjs` with simple assertions:
  - `toScreen` with mirrored=false maps (0,0)->(0,0) and (1,1)->(canvasW,canvasH)
    approximately (object-fit cover: scale = max(canvasW/videoW,
    canvasH/videoH); if the video is 4:3 and the canvas is 800x600, scale 1.0,
    centered without cropping; also test a case with cropping: video 640x480,
    canvas 800x600 -> scale = 800/640 = 1.25, y centered);
  - `toKeyboardSpace` converts the corner of the image correctly;
  - `handToKeys` with a fake index landmark at (0.5, 0.5) of an 800x600 video
    and an image occupying the whole canvas returns the key at the center.
  Print "OK" at the end; run it with `node tools/test_detection.mjs`.

Respond ONLY with the two files, code blocks with header:

