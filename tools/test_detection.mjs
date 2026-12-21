/**
 * tools/test_detection.mjs
 * ---------------------------------------------------------------------------
 * Simple tests (assertions) for the src/detection.js module.
 * Run with:  node tools/test_detection.mjs
 * ---------------------------------------------------------------------------
 */

import assert from 'node:assert/strict';
import {
  FINGERS,
  FINGER_ORDER,
  PIANO_W,
  PIANO_H,
  fitCover,
  toScreen,
  toKeyboardSpace,
  handToKeys,
  debounceKeys,
  createKeyDebouncer,
  resetDebounce,
} from '../src/detection.js';

/** Approximate comparison (floats). */
function close(a, b, eps = 1e-6, msg = '') {
  assert.ok(Math.abs(a - b) <= eps, `${msg} expected ~${b}, got ${a}`);
}

/* ---------------------------------------------------------------- 1) FINGERS */
assert.deepEqual(FINGERS, { thumb: 4, index: 8, middle: 12, ring: 16, pinky: 20 });
assert.deepEqual(FINGER_ORDER, ['thumb', 'index', 'middle', 'ring', 'pinky']);
assert.equal(PIANO_W, 807);
assert.equal(PIANO_H, 156);

/* ------------------------------------------- 2) toScreen — 4:3 video == canvas */
{
  // video 800x600, canvas 800x600 -> scale 1.0, no cropping
  const fit = fitCover(800, 600, 800, 600);
  close(fit.scale, 1.0, 1e-9, 'scale');
  close(fit.offX, 0, 1e-9, 'offX');
  close(fit.offY, 0, 1e-9, 'offY');

  const pts = toScreen([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0.5, y: 0.5 }], 800, 600, 800, 600, false);
  close(pts[0].x, 0, 1e-9, '(0,0).x');
  close(pts[0].y, 0, 1e-9, '(0,0).y');
  close(pts[1].x, 800, 1e-9, '(1,1).x');
  close(pts[1].y, 600, 1e-9, '(1,1).y');
  close(pts[2].x, 400, 1e-9, '(0.5,0.5).x');
  close(pts[2].y, 300, 1e-9, '(0.5,0.5).y');
}

/* ------------------------------------------- 3) toScreen — 640x480 -> 800x600 */
{
  // scale = max(800/640, 600/480) = 1.25 ; y centered (no cropping here)
  const fit = fitCover(640, 480, 800, 600);
  close(fit.scale, 1.25, 1e-9, 'scale');
  close(fit.offX, 0, 1e-9, 'offX');
  close(fit.offY, 0, 1e-9, 'offY');

  const pts = toScreen([{ x: 0, y: 0 }, { x: 1, y: 1 }], 640, 480, 800, 600, false);
  close(pts[0].x, 0, 1e-9, '(0,0).x');
  close(pts[0].y, 0, 1e-9, '(0,0).y');
  close(pts[1].x, 800, 1e-9, '(1,1).x');
  close(pts[1].y, 600, 1e-9, '(1,1).y');
}

/* ------------------------------------------- 4) toScreen — case WITH cropping */
{
  // video 640x480, canvas 800x400 -> scale 1.25, drawn height 600,
  // 200px excess cropped -> offY = -100 (y centered)
  const fit = fitCover(640, 480, 800, 400);
  close(fit.scale, 1.25, 1e-9, 'scale');
  close(fit.drawH, 600, 1e-9, 'drawH');
  close(fit.offY, -100, 1e-9, 'offY');

  const pts = toScreen(
    [{ x: 0.5, y: 0 }, { x: 0.5, y: 1 }, { x: 0, y: 0.5 }, { x: 1, y: 0.5 }],
    640, 480, 800, 400, false
  );
  close(pts[0].x, 400, 1e-9, 'top.x');
  close(pts[0].y, -100, 1e-9, 'top.y');
  close(pts[1].x, 400, 1e-9, 'bottom.x');
  close(pts[1].y, 500, 1e-9, 'bottom.y');
  close(pts[2].x, 0, 1e-9, 'left.x');
  close(pts[3].x, 800, 1e-9, 'right.x');
}

/* ------------------------------------------- 5) toScreen — mirroring */
{
  const pts = toScreen([{ x: 0.25, y: 0.5 }], 800, 600, 800, 600, true);
  close(pts[0].x, 600, 1e-9, 'mirrored.x'); // 1 - 0.25 = 0.75 -> 600
  close(pts[0].y, 300, 1e-9, 'mirrored.y');

  // with cropping: video 640x480, canvas 800x400
  const p2 = toScreen([{ x: 0.25, y: 0.5 }], 640, 480, 800, 400, true);
  close(p2[0].x, 600, 1e-9, 'mirrored+crop.x');
  close(p2[0].y, 200, 1e-9, 'mirrored+crop.y');
}

/* ------------------------------------------- 6) toKeyboardSpace */
{
  // 1:1 image at the corner (0,0) -> identity
  const r1 = { x: 0, y: 0, w: PIANO_W, h: PIANO_H };
  const a = toKeyboardSpace(0, 0, r1);
  close(a.x, 0, 1e-9, 'top-left corner');
  close(a.y, 0, 1e-9, 'top-left corner');
  const b = toKeyboardSpace(PIANO_W, PIANO_H, r1);
  close(b.x, PIANO_W, 1e-9, 'bottom-right corner');
  close(b.y, PIANO_H, 1e-9, 'bottom-right corner');

  // Image offset on the canvas
  const r2 = { x: 100, y: 50, w: PIANO_W, h: PIANO_H };
  const c = toKeyboardSpace(100, 50, r2);
  close(c.x, 0, 1e-9, 'offset corner');
  close(c.y, 0, 1e-9, 'offset corner');
  const d = toKeyboardSpace(907, 206, r2);
  close(d.x, PIANO_W, 1e-9, 'offset end');
  close(d.y, PIANO_H, 1e-9, 'offset end');

  // Resized image (half the size)
  const r3 = { x: 0, y: 0, w: PIANO_W / 2, h: PIANO_H / 2 };
  const e = toKeyboardSpace(PIANO_W / 4, PIANO_H / 4, r3);
  close(e.x, PIANO_W / 2, 1e-9, 'scale x');
  close(e.y, PIANO_H / 2, 1e-9, 'scale y');

  // Outside the rectangle -> NaN
  assert.ok(Number.isNaN(toKeyboardSpace(-1, 10, r1).x), 'outside (left)');
  assert.ok(Number.isNaN(toKeyboardSpace(10, PIANO_H + 1, r1).y), 'outside (bottom)');
  assert.ok(Number.isNaN(toKeyboardSpace(10, 10, { x: 100, y: 0, w: 807, h: 156 }).x), 'outside (offset)');
}

/* ------------------------------------------- 7) handToKeys */
{
  // fake keyAt: only "has a key" in the central region of the keyboard
  const calls = [];
  const fakeKeyAt = (layout, x, y) => {
    calls.push([x, y]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (x < 300 || x > 500 || y < 50 || y > 100) return null;
    return { midi: 60, note: 'C4', type: 'white' };
  };

  // 21 landmarks: all at (0.1, 0.1), except the index finger at (0.5, 0.5)
  const landmarks = Array.from({ length: 21 }, () => ({ x: 0.1, y: 0.1 }));
  landmarks[FINGERS.index] = { x: 0.5, y: 0.5 };

  // video 800x600, canvas 800x600, piano image occupying the whole canvas
  const imgRect = { x: 0, y: 0, w: 800, h: 600 };
  const res = handToKeys({ landmarks }, { fake: true }, imgRect, {
    videoW: 800,
    videoH: 600,
    canvasW: 800,
    canvasH: 600,
    mirrored: false,
    keyAt: fakeKeyAt,
  });

  // index finger at (0.5,0.5) -> canvas (400,300) -> keyboard (403.5, 78)
  assert.ok(calls.some(([x, y]) => Math.abs(x - 403.5) < 1e-6 && Math.abs(y - 78) < 1e-6),
    'keyAt called at the center of the keyboard');
  assert.ok(res.fingers.index, 'index finger over a key');
  assert.equal(res.fingers.index.midi, 60);
  assert.equal(res.fingers.index.note, 'C4');
  assert.equal(res.fingers.index.type, 'white');
  assert.equal(res.primary, res.fingers.index, 'primary == index finger');

  // Fingers outside the key region -> null
  assert.equal(res.fingers.thumb, null);
  assert.equal(res.fingers.pinky, null);

  // Index finger outside the keyboard -> primary null
  const lm2 = Array.from({ length: 21 }, () => ({ x: 0.1, y: 0.1 }));
  const res2 = handToKeys({ landmarks: lm2 }, { fake: true }, imgRect, {
    videoW: 800, videoH: 600, canvasW: 800, canvasH: 600, mirrored: false, keyAt: fakeKeyAt,
  });
  assert.equal(res2.primary, null);

  // Invalid hand -> everything null
  const res3 = handToKeys({ landmarks: [] }, {}, imgRect, { keyAt: fakeKeyAt });
  assert.equal(res3.primary, null);
  assert.equal(res3.fingers.index, null);

  // Mirrored: index finger at x=0.5 stays in the center; x=0.25 becomes 0.75
  const lm4 = Array.from({ length: 21 }, () => ({ x: 0.1, y: 0.1 }));
  lm4[FINGERS.index] = { x: 0.25, y: 0.5 };
  const calls4 = [];
  handToKeys({ landmarks: lm4 }, {}, imgRect, {
    videoW: 800, videoH: 600, canvasW: 800, canvasH: 600, mirrored: true,
    keyAt: (l, x, y) => { calls4.push([x, y]); return null; },
  });
  assert.ok(calls4.some(([x]) => Math.abs(x - 0.75 * PIANO_W) < 1e-6), 'mirrored index finger');
}

/* ------------------------------------------- 8) debounceKeys */
{
  resetDebounce();
  const k1 = { midi: 60, note: 'C4', type: 'white' };
  const k2 = { midi: 62, note: 'D4', type: 'white' };
  const mk = (k) => ({
    fingers: { thumb: null, index: k, middle: null, ring: null, pinky: null },
    primary: k,
  });

  // First reading: accepted immediately
  let out = debounceKeys(mk(k2), null, 80, 1000);
  assert.equal(out.primary.midi, 62);

  // Same key: stable
  out = debounceKeys(mk(k2), out, 80, 1050);
  assert.equal(out.primary.midi, 62);

  // Recent change: still holds the previous one (< holdMs)
  let out3 = debounceKeys(mk(k1), out, 80, 1060);
  assert.equal(out3.primary.midi, 62);

  // After holdMs: accepts the new key
  let out4 = debounceKeys(mk(k1), out3, 80, 1150);
  assert.equal(out4.primary.midi, 60);

  // Debouncer with isolated state
  const d = createKeyDebouncer(80);
  let a = d(mk(k2), null, 0);
  assert.equal(a.primary.midi, 62);
  let b = d(mk(k1), a, 10);
  assert.equal(b.primary.midi, 62);
  let c = d(mk(k1), b, 200);
  assert.equal(c.primary.midi, 60);
}

console.log('OK');
