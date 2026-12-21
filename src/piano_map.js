/**
 * src/piano_map.js
 * Keyboard map — ESM, pure functions.
 *
 * The image piano.png (807 x 156 px) has 36 white keys, and each white key
 * represents ONE consecutive semitone, from MIDI 24 (C1) up to MIDI 59 (B3).
 *
 * Naming convention (fixed by the app):
 *   name = NOTE_NAMES[midi % 12] + (Math.floor(midi / 12) - 1)
 * E.g.: 24 -> "C1", 25 -> "C#1", 31 -> "G1", 35 -> "B1", 59 -> "B3",
 *       60 -> "C4", 82 -> "A#5", 84 -> "C6".
 */

// Keyboard image dimensions (px).
export const KEYBOARD = { width: 807, height: 156 };

// Number of white keys and the MIDI value of the leftmost white key.
export const WHITE_KEYS = 36;
export const MIDI_START = 24;

// Names of the 12 note classes (app convention).
export const NOTE_NAMES = [
  'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B',
];

// Black keys (C#, D#, F#, G#, A#) whose MIDI falls within the range covered by
// the white keys (24..59). There are exactly 15 of them.
export const BLACK_MIDIS = [
  25, 27, 30, 32, 34, // C#1, D#1, F#1, G#1, A#1
  37, 39, 42, 44, 46, // C#2, D#2, F#2, G#2, A#2
  49, 51, 54, 56, 58, // C#3, D#3, F#3, G#3, A#3
];

// Ratio of the black key size relative to the white keys.
const BLACK_RATIO = 0.62;

/**
 * Converts a MIDI number into a note name, using the app convention.
 * @param {number} midi
 * @returns {string} e.g.: 24 -> "C1", 60 -> "C4"
 */
export function midiToNote(midi) {
  // Normalize the remainder to tolerate negative MIDI (no change for values >= 0).
  const pitchClass = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  return NOTE_NAMES[pitchClass] + octave;
}

/**
 * Builds the keyboard geometry.
 * - White keys: 36 rectangles side by side occupying the whole width/height.
 * - Black keys: 15 rectangles, centered on the RIGHT edge of the white key
 *   immediately to their left (the previous white key), at 62% of the size.
 *
 * @param {number} width  total width (defaults to KEYBOARD.width)
 * @param {number} height total height (defaults to KEYBOARD.height)
 */
export function buildLayout(width = KEYBOARD.width, height = KEYBOARD.height) {
  const whiteW = width / WHITE_KEYS;

  // --- White keys ---
  const white = [];
  for (let index = 0; index < WHITE_KEYS; index += 1) {
    const midi = MIDI_START + index;
    white.push({
      index,
      midi,
      note: midiToNote(midi),
      x: index * whiteW,
      y: 0,
      w: whiteW,
      h: height,
    });
  }

  // --- Black keys ---
  const blackW = BLACK_RATIO * whiteW;
  const blackH = BLACK_RATIO * height;
  const black = BLACK_MIDIS.map((midi) => {
    // The white key immediately to the left of the black key has index (midi - 24) - 1.
    const leftIndex = midi - MIDI_START - 1;
    // The black key is centered on the right edge of that white key.
    const centerX = (leftIndex + 1) * whiteW;
    return {
      midi,
      note: midiToNote(midi),
      x: centerX - blackW / 2,
      y: 0,
      w: blackW,
      h: blackH,
    };
  });

  return { width, height, whiteW, white, black };
}

/**
 * Returns the white key that contains the point (x, y), or null.
 * Valid range: x in [first.x, last.x + last.w) and y in [0, height).
 */
export function findWhiteKeyAt(layout, x, y) {
  const white = layout && layout.white;
  if (!Array.isArray(white) || white.length === 0) return null;

  const height = layout.height != null ? layout.height : white[0].h;
  if (!(y >= 0 && y < height)) return null;

  const first = white[0];
  const last = white[white.length - 1];
  if (!(x >= first.x && x < last.x + last.w)) return null;

  // Index estimate + exact check (defensive against rounding errors).
  const estimate = Math.floor((x - first.x) / first.w);
  const i = Math.min(Math.max(estimate, 0), white.length - 1);
  const key = white[i];
  return x >= key.x && x < key.x + key.w ? key : null;
}

/**
 * Returns the black key whose rectangle contains the point (x, y), or null.
 */
export function findBlackKeyAt(layout, x, y) {
  const black = layout && layout.black;
  if (!Array.isArray(black)) return null;

  for (let i = 0; i < black.length; i += 1) {
    const k = black[i];
    if (x >= k.x && x < k.x + k.w && y >= k.y && y < k.y + k.h) return k;
  }
  return null;
}

/**
 * Key under the point: the black key takes priority over the white key.
 * @returns {{ midi: number, note: string, type: 'black' | 'white' } | null}
 */
export function keyAt(layout, x, y) {
  const blackKey = findBlackKeyAt(layout, x, y);
  if (blackKey) return { midi: blackKey.midi, note: blackKey.note, type: 'black' };

  const whiteKey = findWhiteKeyAt(layout, x, y);
  if (whiteKey) return { midi: whiteKey.midi, note: whiteKey.note, type: 'white' };

  return null;
}
