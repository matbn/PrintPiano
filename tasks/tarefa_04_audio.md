# Task 4: src/audio.js — Web Audio synthesizer

Write the file `src/audio.js` (ESM, no dependencies) with a simple
synthesizer for Piano XR.

## Specification
Export the class `PianoSynth`:

- `constructor()` — creates the `AudioContext` (lazy: only on the first
  `noteOn`, to respect autoplay). `this.ctx = null`.
- `noteOn(midi)` — plays a note:
  - frequency: `440 * 2 ** ((midi - 69) / 12)`;
  - simple "piano-ish" timbre: 2 oscillators (sine + triangle one octave
    above with lower gain) going through a gain with a short ADSR envelope
    (attack 0.005, decay 0.1, sustain 0.6, release 0.25);
  - keeps a map `midi -> { oscs, gain }` to allow sustaining;
  - if the note is already sounding, ignore it (or re-trigger it smoothly).
- `noteOff(midi)` — envelope release and cleanup.
- `allOff()` — turns everything off (useful when switching hands/losing
  tracking).
- `get on()` — state (true if ctx exists and isn't suspended).
- `async resume()` — resumes the context (called by a user gesture).
- Voice limit: at most 10 simultaneous notes (discard the oldest ones).

## Rules
- Pure JavaScript, ESM, comments in Portuguese.
- No dependencies; use only the Web Audio API.
- Don't test with node (no DOM/AudioContext); write defensive code
  (`typeof AudioContext !== 'undefined'` isn't necessary — the app runs in the
  browser, but guard `noteOn` if ctx doesn't exist).

Respond ONLY with the file in a code block:

