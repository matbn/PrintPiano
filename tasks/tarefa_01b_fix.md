# Task 1b: fix midiToNote in src/piano_map.js

The test `tools/test_piano_map.mjs` failed with:
  FAILED: midiToNote(25) (expected C#1, got D1)

## Diagnosis
The current code does `octave = Math.floor(midi / 12) - 1`, which is the
SCIENTIFIC numbering (MIDI 24 => "C0"). But the project specification uses the
"scientific-1" numbering: MIDI 24 => "C1", MIDI 84 => "C6" (all C notes go
from 1 to 6).

## Required fix
In `src/piano_map.js`, in the `midiToNote` function, replace:

  const octave = Math.floor(midi / 12) - 1;

with:

  const octave = Math.floor(midi / 12);

So: midi 24 => C1, 25 => C#1, 33 => A1, 60 => C4, 84 => C6, 82 => A#5.
DO NOT change anything else in the file.

Respond ONLY with the corrected snippet of the function in a code block:

```src/piano_map.js
...
```
