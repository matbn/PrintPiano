# Task 6: src/main.js — integration (camera + loop + render + audio)

Write the file `src/main.js` (ESM) that integrates everything. Before
writing, READ the existing project files (I provided the key snippets below):

## API of the existing modules

`src/hand_tracker.js`:
- `new HandTracker(videoEl)`
- `await tracker.init()` — loads model/WASM; throws an error on failure.
- `tracker.detect(timestampMs)` -> `[{ landmarks: [{x,y}...21], handedness: 'Left'|'Right', score }]`
  (normalized coordinates 0..1 of the video; video without a frame yet -> []).
- `tracker.close()`.

`src/piano_map.js`:
- `KEYBOARD = { width: 807, height: 156 }`
- `buildLayout(width?, height?)` -> `{ white: [36 keys], black: [15 keys] }`
  each key `{ midi, note, x, y, w, h }` (white: x=i*(807/36), y=0, h=156).
- `keyAt(layout, x, y)` -> `{ midi, note, type }` or null.

`src/detection.js`:
- `toScreen(landmarks, videoW, videoH, canvasW, canvasH, mirrored=true)`
  -> `[{x,y}]` in canvas pixels (object-fit cover; mirrored mirrors).
- `toKeyboardSpace(screenX, screenY, imgRect)` -> `{x,y}` in pixels of the
  piano image, or `{x:NaN,y:NaN}` if outside. imgRect = `{x,y,w,h}`.
- `handToKeys(hand, layout, imgRect, opts)` -> `{ fingers: {thumb,index,middle,ring,pinky}, primary }`
  with each key `{ midi, note, type }` or null. opts: `{ videoW, videoH,
  canvasW, canvasH, mirrored }`.
- `createKeyDebouncer(holdMs)` -> `(current, previous, now?) => {fingers, primary}`.

`src/audio.js`:
- `new PianoSynth()`
- `synth.noteOn(midi)`, `synth.noteOff(midi)`, `synth.allOff()`,
  `await synth.resume()`, `synth.on`.

`index.html` has: `#cam` (video, hidden), `#scene` (canvas 960x540),
`#btn-start`, `#btn-stop`, `#sens` (range 0..1), `#status`, `#now-playing`.
The piano image is at `assets/piano.png`.

## main.js flow
1. `#btn-start` click:
   - `synth.resume()` (user gesture);
   - `getUserMedia({ video: { width: 1280, height: 720 }, audio: false })`,
     attach it to `#cam`, `await video.play()`;
   - `tracker.init()`;
   - load `new Image()` with `src='assets/piano.png'` (wait for onload);
   - start the `requestAnimationFrame` loop.
2. Loop (each frame):
   - `const hands = tracker.detect(performance.now())`;
   - draw on the 960x540 canvas:
     a) video with object-fit cover, MIRRORED horizontally
        (ctx.save(); ctx.translate(canvasW,0); ctx.scale(-1,1); drawImage(cover); ctx.restore());
     b) piano image at the bottom center:
        width = canvasW * 0.9; proportional height (807:156);
        x = (canvasW - width)/2; y = canvasH - height - 8;
        (keep `imgRect = {x, y, w, h}` for the mapping);
     c) for each hand: convert landmarks with `toScreen(pts, videoW, videoH,
        canvasW, canvasH, true)` and draw 21 circles (radius 3) — color per
        finger (use a simple palette); connect them with thin lines if you
        want (optional);
     d) compute `keys = handToKeys(hand, layout, imgRect, {videoW, videoH,
        canvasW, canvasH, mirrored: true})` for each hand;
     e) apply debounce per hand (`createKeyDebouncer(80)` — one per hand,
        identify it by handedness);
     f) primary key (index finger) changed -> `noteOff` the previous one,
        `noteOn` the new one; left the keyboard -> `noteOff`;
     g) highlight the active key on the canvas (translucent white rectangle
        over the key: use the key's x/y/w/h from the layout, added to
        imgRect);
     h) update `#now-playing` (primary note or "—") and `#status`
        (e.g., "2 hands detected" / "1 hand" / "waiting...").
3. `#btn-stop`: cancels the loop, `tracker.close()`, `synth.allOff()`,
   stops the tracks (`stream.getTracks().forEach(t => t.stop())`),
   `#status` = "Camera off".
4. Errors (getUserMedia denied, init failed): show them in `#status` and in
   the console.
5. Slider `#sens`: use it to scale the minimum finger height over the
   keyboard? Simple: don't use it for now (leave it without a function, or
   map it to the debounce holdMs: holdMs = 40 + (1 - sens) * 120).

## Rules
- Pure JavaScript, ESM, comments in Portuguese.
- Don't rewrite the other modules; just import them (`./hand_tracker.js` etc.).
- Keep it simple and readable; no framework.
- Respond ONLY with the file:

