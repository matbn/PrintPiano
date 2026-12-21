/**
 * tools/test_piano_map.mjs
 * Tests for the corrected spec of src/piano_map.js.
 * Run with: node tools/test_piano_map.mjs
 */

import {
  KEYBOARD,
  WHITE_KEYS,
  MIDI_START,
  NOTE_NAMES,
  BLACK_MIDIS,
  midiToNote,
  buildLayout,
  findWhiteKeyAt,
  findBlackKeyAt,
  keyAt,
} from '../src/piano_map.js';

let checks = 0;

function check(cond, msg) {
  if (!cond) {
    console.error(`FAILED: ${msg}`);
    process.exit(1);
  }
  checks += 1;
}

function checkClose(a, b, msg, eps = 1e-9) {
  check(Math.abs(a - b) <= eps, `${msg} (got=${a}, expected=${b})`);
}

// ---------------------------------------------------------------------------
// 1. Constants
// ---------------------------------------------------------------------------
check(KEYBOARD.width === 807, 'KEYBOARD.width must be 807');
check(KEYBOARD.height === 156, 'KEYBOARD.height must be 156');
check(WHITE_KEYS === 36, 'WHITE_KEYS must be 36');
check(MIDI_START === 24, 'MIDI_START must be 24');
check(NOTE_NAMES.length === 12, 'NOTE_NAMES must have 12 names');
check(BLACK_MIDIS.length === 15, 'BLACK_MIDIS must have 15 MIDI values');

// ---------------------------------------------------------------------------
// 2. midiToNote — app convention
//    (31 -> "G1": 31 % 12 = 7 -> 'G'; the "G#1" in the old spec was a typo)
// ---------------------------------------------------------------------------
const expectedNames = [
  [24, 'C1'],
  [25, 'C#1'],
  [31, 'G1'],
  [32, 'G#1'],
  [35, 'B1'],
  [36, 'C2'],
  [47, 'B2'],
  [48, 'C3'],
  [59, 'B3'],
  [60, 'C4'],
  [82, 'A#5'],
  [84, 'C6'],
];
for (const [midi, expected] of expectedNames) {
  check(midiToNote(midi) === expected, `midiToNote(${midi}) must be "${expected}"`);
}

// ---------------------------------------------------------------------------
// 3. Layout: white keys
// ---------------------------------------------------------------------------
const layout = buildLayout();
const whiteW = KEYBOARD.width / WHITE_KEYS;

check(layout.white.length === 36, 'layout.white must have 36 keys');
check(layout.black.length === 15, 'layout.black must have 15 keys');

check(layout.white[0].index === 0, 'white[0].index must be 0');
check(layout.white[0].midi === 24, 'white[0].midi must be 24');
check(layout.white[0].note === 'C1', 'white[0].note must be "C1"');
check(layout.white[0].x === 0, 'white[0].x must be 0');
check(layout.white[0].y === 0, 'white[0].y must be 0');
checkClose(layout.white[0].w, whiteW, 'white[0].w must be width/36');
check(layout.white[0].h === KEYBOARD.height, 'white[0].h must be the total height');

check(layout.white[35].index === 35, 'white[35].index must be 35');
check(layout.white[35].midi === 59, 'white[35].midi must be 59');
check(layout.white[35].note === 'B3', 'white[35].note must be "B3"');
checkClose(layout.white[35].x, 35 * whiteW, 'white[35].x must be 35*whiteW');
checkClose(
  layout.white[35].x + layout.white[35].w,
  KEYBOARD.width,
  'the last white key ends at width',
);

// All white keys: midi = 24 + index, consistent note, x = index * whiteW.
layout.white.forEach((k, i) => {
  check(k.index === i, `white[${i}].index must be ${i}`);
  check(k.midi === MIDI_START + i, `white[${i}].midi must be ${MIDI_START + i}`);
  check(k.note === midiToNote(MIDI_START + i), `white[${i}].note must be consistent with midi`);
  checkClose(k.x, i * whiteW, `white[${i}].x must be ${i}*whiteW`);
  check(k.y === 0, `white[${i}].y must be 0`);
  checkClose(k.w, whiteW, `white[${i}].w must be whiteW`);
  check(k.h === KEYBOARD.height, `white[${i}].h must be height`);
});

// ---------------------------------------------------------------------------
// 4. Layout: black keys
// ---------------------------------------------------------------------------
const expectedBlackMidis = [25, 27, 30, 32, 34, 37, 39, 42, 44, 46, 49, 51, 54, 56, 58];
check(
  JSON.stringify(layout.black.map((b) => b.midi)) === JSON.stringify(expectedBlackMidis),
  'the black key MIDI values must be the corrected list (15 keys)',
);

layout.black.forEach((b, i) => {
  const midi = expectedBlackMidis[i];
  check(b.midi === midi, `black key ${i} must have midi ${midi}`);
  check(b.note === midiToNote(midi), `black key ${i} must have note "${midiToNote(midi)}"`);
  check(b.y === 0, `black key ${i} must start at y=0`);
  checkClose(b.w, 0.62 * whiteW, `width of black key ${i} must be 0.62*whiteW`);
  checkClose(b.h, 0.62 * KEYBOARD.height, `height of black key ${i} must be 0.62*height`);

  // Centered on the right edge of the previous white key: centerX = (midi - 24) * whiteW
  const centerX = (midi - MIDI_START) * whiteW;
  checkClose(b.x + b.w / 2, centerX, `center of black key ${i} on the previous white key edge`);
  checkClose(b.x, centerX - (0.62 * whiteW) / 2, `x of black key ${i}`);
  check(
    b.x >= 0 && b.x + b.w <= KEYBOARD.width,
    `black key ${i} must fit within the keyboard width`,
  );
});

// Case explicitly requested: C#1 (midi 25) centered at x = 1 * whiteW.
const cSharp1 = layout.black[0];
check(cSharp1.midi === 25, 'the first black key must be midi 25');
check(cSharp1.note === 'C#1', 'the first black key must be "C#1"');
checkClose(
  cSharp1.x + cSharp1.w / 2,
  1 * whiteW,
  'C#1 centered on the right edge of white key 0 (C1) => center at 1*whiteW',
);
checkClose(
  cSharp1.x,
  1 * whiteW - (0.62 * whiteW) / 2,
  'x of C#1 = 1*whiteW - w/2',
);

// ---------------------------------------------------------------------------
// 5. findWhiteKeyAt
// ---------------------------------------------------------------------------
check(findWhiteKeyAt(layout, 0, 10) === layout.white[0], 'x=0 must find white key 0');
check(
  findWhiteKeyAt(layout, layout.white[35].x + layout.white[35].w - 1e-6, 10) ===
    layout.white[35],
  'x at the end must find white key 35',
);
check(findWhiteKeyAt(layout, whiteW, 10) === layout.white[1], 'x=whiteW must find white key 1');

// The center of each white key resolves to that same white key.
layout.white.forEach((k) => {
  const r = findWhiteKeyAt(layout, k.x + k.w / 2, KEYBOARD.height / 2);
  check(r === k, `the center of white key ${k.index} must resolve to itself`);
});

// ---------------------------------------------------------------------------
// 6. findBlackKeyAt
// ---------------------------------------------------------------------------
layout.black.forEach((b) => {
  const r = findBlackKeyAt(layout, b.x + b.w / 2, b.h / 2);
  check(r === b, `the center of black key ${b.note} must resolve to itself`);
});
check(
  findBlackKeyAt(layout, 0.5 * whiteW, 10) === null,
  'a point between white keys (left of C#1) must not find a black key',
);
check(
  findBlackKeyAt(layout, cSharp1.x + cSharp1.w / 2, KEYBOARD.height - 1) === null,
  'below the black key height must not find a black key',
);

// ---------------------------------------------------------------------------
// 7. keyAt — black key priority
// ---------------------------------------------------------------------------
const w9 = layout.white[9];
check(w9.midi === 33, 'white key 9 must have midi 33');
check(w9.note === 'A1', 'white key 9 must be "A1"');

const r9 = keyAt(layout, w9.x + w9.w / 2, KEYBOARD.height / 2);
check(r9 !== null, 'keyAt at the center of white key 9 must not be null');
check(r9.midi === 33, 'keyAt at the center of white key 9 must return midi 33');
check(r9.note === 'A1', 'keyAt at the center of white key 9 must return "A1"');
check(r9.type === 'white', 'keyAt at the center of white key 9 must return type "white"');

const rc = keyAt(layout, cSharp1.x + cSharp1.w / 2, 10);
check(rc !== null, 'keyAt at the center of C#1 must not be null');
check(rc.midi === 25, 'keyAt at the center of C#1 must return midi 25');
check(rc.note === 'C#1', 'keyAt at the center of C#1 must return "C#1"');
check(rc.type === 'black', 'keyAt at the center of C#1 must return type "black"');

// Priority: the same x is also over white key 1 (C#1), but the black key wins.
const rp = keyAt(layout, cSharp1.x + cSharp1.w / 2, 1);
check(rp.type === 'black' && rp.midi === 25, 'the black key has priority over the white key');

// Below the black key height, the white key wins.
const rb = keyAt(layout, cSharp1.x + cSharp1.w / 2, KEYBOARD.height - 5);
check(rb !== null && rb.type === 'white', 'below the black key must return a white key');
check(rb.midi === 25, 'below the black key must return the white key with midi 25');

// ---------------------------------------------------------------------------
// 8. Outside the keyboard => null
// ---------------------------------------------------------------------------
check(findWhiteKeyAt(layout, -1, 10) === null, 'negative x: white key null');
check(findWhiteKeyAt(layout, KEYBOARD.width, 10) === null, 'x = width: white key null');
check(findWhiteKeyAt(layout, 100, -1) === null, 'negative y: white key null');
check(findWhiteKeyAt(layout, 100, KEYBOARD.height) === null, 'y = height: white key null');
check(findBlackKeyAt(layout, -1, 10) === null, 'negative x: black key null');
check(findBlackKeyAt(layout, KEYBOARD.width + 1, 10) === null, 'x outside: black key null');
check(findBlackKeyAt(layout, 100, -1) === null, 'negative y: black key null');
check(findBlackKeyAt(layout, 100, KEYBOARD.height) === null, 'y = height: black key null');
check(keyAt(layout, -5, 5) === null, 'keyAt outside (left) must be null');
check(keyAt(layout, KEYBOARD.width + 5, 5) === null, 'keyAt outside (right) must be null');
check(keyAt(layout, 100, -5) === null, 'keyAt outside (above) must be null');
check(keyAt(layout, 100, KEYBOARD.height + 5) === null, 'keyAt outside (below) must be null');

// ---------------------------------------------------------------------------
// 9. buildLayout with custom dimensions (proportional)
// ---------------------------------------------------------------------------
const custom = buildLayout(720, 120);
const customW = 720 / 36;
check(custom.white.length === 36 && custom.black.length === 15, 'custom layout keeps the counts');
checkClose(custom.white[0].w, customW, 'custom layout: white key width');
checkClose(custom.black[0].x + custom.black[0].w / 2, 1 * customW, 'custom layout: center of C#1');
checkClose(custom.black[0].h, 0.62 * 120, 'custom layout: black key height');

console.log(`OK (${checks} checks)`);
