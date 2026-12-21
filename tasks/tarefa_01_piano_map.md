# Task 1: src/piano_map.js — keyboard geometry

Write the file `src/piano_map.js` (ESM, no dependencies) that defines the
geometry of the keyboard in `piano.png` (807 x 156 px).

## Specification
The keyboard has 36 white keys (C1 to C6, MIDI 24 to 84) and black keys
(C#, D#, F#, G#, A# of each octave). The image is a photo/vector of the
keyboard seen from the front; assume that the keys area occupies the full
width of the image.

Export:

1. `KEYBOARD = { width: 807, height: 156 }`
2. `WHITE_KEYS = 36`, `MIDI_START = 24` (C1), `MIDI_END = 84` (C6)
3. `buildLayout(width, height) -> { white: [...], black: [...] }` where:
   - `white`: array of 36 objects `{ index, midi, note, x, y, w, h }` with
     `index` 0..35, `midi = 24 + index`, `note` as "C1".."C6", and the
     rectangle of the white key in pixels (x = starting position, y = top,
     w, h = height). White width = width / 36; the white key occupies the
     full height of the image.
   - `black`: array of objects `{ midi, note, x, y, w, h }` for each black
     key (C#, D#, F#, G#, A# of octaves 1..5 — 5 complete octaves).
     Positioning: black key between two neighboring white keys (e.g., C#1
     between C1 and D1), centered on the border between them; black width =
     0.62 * white width; black height = 0.62 * image height, top at y=0.
     Map by octave: within octave n (C n to B n), the black keys are:
     C# (between C and D), D# (between D and E), F# (between F and G),
     G# (between G and A), A# (between A and B).
4. `midiToNote(midi) -> string` ("C1".."C6", sharps as "C#1")
5. `findWhiteKeyAt(layout, x, y) -> whiteKey | null` — given the position
   (x, y) in pixels, returns the white key that contains the point (x between
   left and left+w, y between 0 and height), or null.
6. `findBlackKeyAt(layout, x, y) -> blackKey | null` — same for black keys
   (rectangle of the black key).
7. `keyAt(layout, x, y) -> { midi, note, type } | null` — returns the black
   key if the point falls on a black key (black keys have priority),
   otherwise the white one, otherwise null.

## Rules
- Pure JavaScript, ESM (`export`), comments in Portuguese.
- Pure functions, no DOM.
- Also write `tools/test_piano_map.mjs` that imports the module and makes
  simple assertions (e.g., 36 white keys, C1 midi 24, C#1 between C1 and D1,
  keyAt at the center of the 10th white key returns the correct note) and
  prints "OK" at the end; run it with `node tools/test_piano_map.mjs`.

Respond ONLY with the two files, each one inside a code block with the path in
the header, e.g.:

