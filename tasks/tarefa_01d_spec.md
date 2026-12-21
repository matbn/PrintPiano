# Task 1d: rewrite src/piano_map.js (corrected spec)

The previous specification was wrong and generated inconsistent code.
The image `piano.png` (807 x 156 px) has exactly 36 white keys, each one
representing ONE consecutive semitone, numbered from C1 to C6:
- white key 0 = C1 = MIDI 24
- white key 1 = C#1 = MIDI 25
- ...
- white key i = note with MIDI 24 + i
- white key 35 = C6 = MIDI 59 (the name of the note for MIDI 59 is "C6":
  59 = 4*12 + 11 -> B#?? NO. Use the table below.)

## Name table (use EXACTLY this one, it's the app's convention)
name = NOTE_NAMES[midi % 12] + octave, where:
- NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
- octave = Math.floor(midi / 12) - 1
Mandatory verification:
- 24 -> C1, 25 -> C#1, 31 -> G#1, 35 -> B1, 36 -> C2, 47 -> B2,
  48 -> C3, 59 -> B3, 60 -> C4, 84 -> C6, 82 -> A#5.
(If 59 -> "B3", then the last white key is B3, not C6. Follow the table; the
label in the image is illustrative. What matters is the MIDI->name
consistency.)

## Specification of the file `src/piano_map.js` (ESM, pure functions)
Export:

1. `KEYBOARD = { width: 807, height: 156 }`
2. `WHITE_KEYS = 36`, `MIDI_START = 24`
3. `midiToNote(midi)` per the table above (note: no "C6" — the table rules).
4. `buildLayout(width = KEYBOARD.width, height = KEYBOARD.height)`:
   - `white`: array of 36 `{ index, midi, note, x, y, w, h }`, with
     `midi = MIDI_START + index`, `note = midiToNote(midi)`,
     `x = index * (width / 36)`, `y = 0`, `w = width / 36`, `h = height`.
   - `black`: array of 25 `{ midi, note, x, y, w, h }` — black keys
     (C#, D#, F#, G#, A#) of octaves 1..4 (MIDI 25..58, within the range of
     the white keys 24..59). Rules:
     - for each octave n (1..4), the black keys are C#n (midi 12n+1...
       careful: C#n = 12*(n+1)+1? NO. Use: for n from 1 to 4, black keys =
       [12*n+1, 12*n+3, 12*n+6, 12*n+8, 12*n+10] — e.g., octave 1:
       13,15,18,20,22; but 13 < 24 (out of range!). CORRECTION: use only
       black keys with MIDI between 24 and 59: from 25 (C#1) to 58 (A#4):
       [25,27,30,32,34, 37,39,42,44,46, 49,51,54,56,58] — that gives 15
       black keys (octaves 1,2,3) + black keys of octave 4: 61,63,66,68,70
       are out of range (>59). SO: 15 black keys in total, MIDI
       {25,27,30,32,34,37,39,42,44,46,49,51,54,56,58}.
     - position: each black key is centered on the RIGHT border of the white
       key immediately to its left. The white key to the left of MIDI m has
       index (m - 24) - 1 (i.e., the previous white key). centerX =
       (index of the previous white key + 1) * whiteWidth.
       x = centerX - (0.62 * whiteWidth) / 2.
     - dimensions: w = 0.62 * whiteWidth; h = 0.62 * height; y = 0.
5. `findWhiteKeyAt(layout, x, y)` — returns the white key that contains the
   point (x in [first.x, last.x+last.w), y in [0, height)), otherwise null.
6. `findBlackKeyAt(layout, x, y)` — returns the black key whose rectangle
   contains the point, otherwise null.
7. `keyAt(layout, x, y)` — black has priority; otherwise white; otherwise
   null. Returns `{ midi, note, type }` ('black' | 'white').

## Also update `tools/test_piano_map.mjs` for the new spec
- 36 white keys; white[0] midi 24 note "C1"; white[35] midi 59 note "B3".
- midiToNote: 24->C1, 25->C#1, 60->C4, 84->C6.
- 15 black keys with the listed MIDI; C#1 centered on the border between
  white key 0 (C1) and white key 1 (C#1)... ATTENTION: C#1 (midi 25) has the
  white key to its left (midi 24, C1, index 0) and is centered on its right
  border, i.e., at x = 1 * whiteW. Test this.
- keyAt at the center of white key 9 (midi 33, A1) returns A1/white.
- keyAt over the center of C#1 returns C#1/black.
- Find outside the keyboard returns null.
Print "OK (N checks)" at the end; run it with `node tools/test_piano_map.mjs`.

## Rules
- Pure JavaScript, ESM, comments in Portuguese.
- Respond with BOTH complete files, code blocks with header:

