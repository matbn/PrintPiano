# Task 1c: fix octave in midiToNote (src/piano_map.js)

The test still fails: midiToNote(24) expected "C1" and returned "C2".

Correct rule (already validated): the note name comes from NOTE_NAMES[midi % 12]
(0=C, 1=C#, ..., 11=B) and the OCTAVE is Math.floor(midi / 12) - 1.
Verification:
- 24 -> floor(24/12)-1 = 1, name C => "C1" ✓
- 25 -> floor(25/12)-1 = 1, name C# => "C#1" ✓
- 60 -> floor(60/12)-1 = 4, name C => "C4" ✓
- 84 -> floor(84/12)-1 = 6, name C => "C6" ✓
- 82 -> floor(82/12)-1 = 5, name A# => "A#5" ✓

The current function looks like this:

```js
export function midiToNote(midi) {
  const octave = Math.floor(midi / 12);
  const note = NOTE_NAMES[((midi % 12) + 12) % 12];
  return `${note}${octave}`;
}
```

Fix ONLY the octave line to `Math.floor(midi / 12) - 1`.
Do not change anything else.

Respond ONLY with the corrected function in a code block:

```src/piano_map.js
...
```
