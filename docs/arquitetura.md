# PrintPiano — Piano XR (webcam + MediaPipe)

100% local (browser) app that uses the webcam to recognize finger positions
over a piano keyboard (`piano.png` image) and play notes/chimes.

## Stack (all open-source, no copyleft)
- MediaPipe Tasks Vision (Apache-2.0), vendored in `vendor/mediapipe/`
  - `vendor/mediapipe/vision_bundle.mjs` — JS API (ESM)
  - `vendor/mediapipe/wasm/vision_wasm_internal.{js,wasm}` — WASM runtime
  - `vendor/models/hand_landmarker.task` — hand model (float16)
- No build step: plain JavaScript served by `tools/serve.py` (stdlib).
- Audio: Web Audio API (oscillators), no dependencies.

## Structure
## Keyboard geometry (important)
`piano.png` is 807x156 px. The 36 white keys are consecutive semitones,
MIDI 24..59 (C1..B3 in the app's naming: note name + octave, where octave =
floor(midi/12)-1). 15 black keys (C#1..A#3). White key width = 807/36 px.
See `src/piano_map.js` for the exact layout and `tools/test_piano_map.mjs`
for the verified expectations.

## Rules for the local model
- Write simple code, commented in English, with no npm dependencies.
- Each module is an ESM file (relative `export`/`import`, no bundler).
- Do not edit anything in `vendor/`.
- Do not add external libraries beyond what is already in `vendor/`.
- Test each module in isolation when possible (node has no DOM; for
  pure logic use testable pure functions).
