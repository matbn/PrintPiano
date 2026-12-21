/**
 * src/detection.js
 * ---------------------------------------------------------------------------
 * Converts hand landmarks (21 normalized points in 0..1, MediaPipe Hands
 * style) into keys of the piano drawn from `piano.png` (807 x 156).
 *
 * Pipeline:
 *   landmarks (0..1)
 *     -> canvas pixels   (video with object-fit: cover, possibly mirrored)
 *     -> keyboard image pixels (rectangle where the piano was drawn)
 *     -> { midi, note, type } via keyAt(layout, x, y)
 *
 * Pure ESM, no external dependencies.
 * ---------------------------------------------------------------------------
 */

/* -------------------------------------------------------------------------- */
/* Defensive import of the key mapper                                         */
/* -------------------------------------------------------------------------- */
/*
 * `piano_map.js` may not exist yet (e.g. when running this module's test in
 * isolation). We use a dynamic import with try/catch so the module always
 * loads; `handToKeys` accepts an injected `keyAt` via `opts` (dependency
 * injection), falling back to the real import when it exists.
 */
let _keyAt = null;
try {
  const mod = await import('./piano_map.js');
  if (typeof mod.keyAt === 'function') _keyAt = mod.keyAt;
} catch {
  _keyAt = null;
}

/* -------------------------------------------------------------------------- */
/* Constants                                                                  */
/* -------------------------------------------------------------------------- */

/** Indices of the landmarks used as "fingers" (MediaPipe Hands). */
export const FINGERS = { thumb: 4, index: 8, middle: 12, ring: 16, pinky: 20 };

/** Canonical finger order (useful for stable iteration). */
export const FINGER_ORDER = ['thumb', 'index', 'middle', 'ring', 'pinky'];

/** MediaPipe Hands 21-landmark skeleton connections (pairs of landmark indices). */
export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],          // thumb
  [0, 5], [5, 6], [6, 7], [7, 8],          // index
  [5, 9], [9, 10], [10, 11], [11, 12],     // middle
  [9, 13], [13, 14], [14, 15], [15, 16],   // ring
  [13, 17], [17, 18], [18, 19], [19, 20],  // pinky
  [0, 17],                                 // palm
];

/** Natural dimensions of the keyboard image. */
export const PIANO_W = 807;
export const PIANO_H = 156;

/* -------------------------------------------------------------------------- */
/* 1) object-fit: cover                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Computes how a video (videoW x videoH) is drawn onto a canvas
 * (canvasW x canvasH) with `object-fit: cover`: the scale is as large as
 * possible and the excess is cropped/centered.
 *
 * @returns {{scale:number, drawW:number, drawH:number, offX:number, offY:number}}
 */
export function fitCover(videoW, videoH, canvasW, canvasH) {
  const scale = Math.max(canvasW / videoW, canvasH / videoH);
  const drawW = videoW * scale;
  const drawH = videoH * scale;
  return {
    scale,
    drawW,
    drawH,
    offX: (canvasW - drawW) / 2, // usually <= 0 (excess cropped)
    offY: (canvasH - drawH) / 2,
  };
}

/** Reads x/y from a normalized point, accepting {x,y} or [x,y]. */
function nx(p) {
  if (Array.isArray(p)) return p[0];
  return typeof p?.x === 'number' ? p.x : 0;
}
function ny(p) {
  if (Array.isArray(p)) return p[1];
  return typeof p?.y === 'number' ? p.y : 0;
}

/**
 * 2) Converts normalized landmarks (0..1) to canvas pixels.
 *
 * @param {Array<{x:number,y:number}>} landmarks 21 normalized points
 * @param {number} videoW  source video width
 * @param {number} videoH  source video height
 * @param {number} canvasW canvas width
 * @param {number} canvasH canvas height
 * @param {boolean} mirrored mirrors horizontally (mirror effect)
 * @returns {Array<{x:number,y:number}>}
 */
export function toScreen(landmarks, videoW, videoH, canvasW, canvasH, mirrored = true) {
  if (!Array.isArray(landmarks) || landmarks.length === 0) return [];
  const { drawW, drawH, offX, offY } = fitCover(videoW, videoH, canvasW, canvasH);

  const out = new Array(landmarks.length);
  for (let i = 0; i < landmarks.length; i++) {
    const p = landmarks[i];
    // Mirroring in normalized space: x = 1 - x
    const px = mirrored ? 1 - nx(p) : nx(p);
    const py = ny(p);
    out[i] = { x: offX + px * drawW, y: offY + py * drawH };
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* 3) Canvas -> keyboard image space                                          */
/* -------------------------------------------------------------------------- */

/**
 * Converts canvas pixels to piano image pixels.
 *
 * @param {number} screenX x in canvas pixels
 * @param {number} screenY y in canvas pixels
 * @param {{x:number,y:number,w:number,h:number,imgW?:number,imgH?:number}} imgRect
 *        rectangle where the piano image was drawn on the canvas
 *        (imgW/imgH optional: natural image size, defaults to 807x156)
 * @returns {{x:number,y:number}} or { x: NaN, y: NaN } if outside
 */
export function toKeyboardSpace(screenX, screenY, imgRect) {
  if (!imgRect) return { x: NaN, y: NaN };
  const { x, y, w, h } = imgRect;
  const imgW = imgRect.imgW ?? PIANO_W;
  const imgH = imgRect.imgH ?? PIANO_H;

  if (!w || !h || !Number.isFinite(screenX) || !Number.isFinite(screenY)) {
    return { x: NaN, y: NaN };
  }

  // Relative position (0..1) inside the drawn rectangle
  const rx = (screenX - x) / w;
  const ry = (screenY - y) / h;

  // Outside the keyboard rectangle -> NaN
  if (rx < 0 || rx > 1 || ry < 0 || ry > 1) return { x: NaN, y: NaN };

  return { x: rx * imgW, y: ry * imgH };
}

/* -------------------------------------------------------------------------- */
/* 4) Hand -> keys                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Converts a detected hand into keys.
 *
 * @param {{landmarks:Array}} hand hand with 21 normalized landmarks
 * @param {*} layout layout passed to keyAt (piano_map.js format)
 * @param {{x:number,y:number,w:number,h:number}} imgRect piano drawn on the canvas
 * @param {object} opts
 *        { videoW=640, videoH=480, canvasW=800, canvasH=600,
 *          mirrored=true, keyAt }
 * @returns {{ fingers: {thumb:?key,index:?key,middle:?key,ring:?key,pinky:?key},
 *             primary: ?key }}
 */
export function handToKeys(hand, layout, imgRect, opts = {}) {
  const {
    videoW = 640,
    videoH = 480,
    canvasW = 800,
    canvasH = 600,
    mirrored = true,
    keyAt = _keyAt,
  } = opts;

  const fingers = { thumb: null, index: null, middle: null, ring: null, pinky: null };

  if (!hand || !Array.isArray(hand.landmarks) || hand.landmarks.length < 21) {
    return { fingers, primary: null };
  }
  if (typeof keyAt !== 'function') {
    throw new Error(
      'handToKeys: keyAt unavailable — pass opts.keyAt or make sure src/piano_map.js exports keyAt().'
    );
  }

  // 1) normalized landmarks -> canvas pixels
  const pts = toScreen(hand.landmarks, videoW, videoH, canvasW, canvasH, mirrored);

  // 2) canvas pixels -> keyboard image pixels -> key
  for (const name of FINGER_ORDER) {
    const p = pts[FINGERS[name]];
    const k = toKeyboardSpace(p.x, p.y, imgRect);
    if (!Number.isFinite(k.x) || !Number.isFinite(k.y)) {
      fingers[name] = null; // finger outside the keyboard
      continue;
    }
    fingers[name] = keyAt(layout, k.x, k.y) ?? null;
  }

  // The index finger is the primary tapping finger
  return { fingers, primary: fingers.index };
}

/* -------------------------------------------------------------------------- */
/* 5) Key debounce (stabilization)                                            */
/* -------------------------------------------------------------------------- */

/* Default internal state: finger -> { midi, since } */
const _state = new Map();

/** Clears the debounce internal state (useful in tests / layout changes). */
export function resetDebounce() {
  _state.clear();
}

/** Debounce core, parameterized by a state Map. */
function stabilize(state, current, previous, holdMs, now) {
  const out = { fingers: {}, primary: null };

  // First reading (no history): accept immediately.
  if (!previous) {
    for (const name of FINGER_ORDER) {
      const key = current?.fingers?.[name] ?? null;
      state.set(name, { midi: key ? key.midi : null, since: now });
      out.fingers[name] = key;
    }
    out.primary = current?.primary ?? null;
    state.set('primary', { midi: out.primary ? out.primary.midi : null, since: now });
    return out;
  }

  const step = (id, curKey, prevKey) => {
    const curMidi = curKey ? curKey.midi : null;
    const prevMidi = prevKey ? prevKey.midi : null;

    // Same key as the previous reading: stays stable and resets the timer.
    if (curMidi === prevMidi) {
      state.set(id, { midi: curMidi, since: now });
      return curKey;
    }

    const entry = state.get(id);
    // First time this key appears: schedule the switch.
    if (!entry || entry.midi !== curMidi) {
      state.set(id, { midi: curMidi, since: now });
      return prevKey; // still "holding"
    }
    // The new key has already been stable for holdMs or more: accept the switch.
    if (now - entry.since >= holdMs) {
      state.set(id, { midi: curMidi, since: now });
      return curKey;
    }
    return prevKey; // keeps holding the previous one
  };

  for (const name of FINGER_ORDER) {
    out.fingers[name] = step(name, current?.fingers?.[name] ?? null, previous?.fingers?.[name] ?? null);
  }
  out.primary = step('primary', current?.primary ?? null, previous?.primary ?? null);
  return out;
}

/**
 * Creates a debouncer with isolated state (shares nothing with the global one).
 *
 * @param {number} holdMs minimum time the new key must stay stable
 * @returns {(current:{fingers,primary}, previous:?{fingers,primary}, now?:number)=>{fingers,primary}}
 */
export function createKeyDebouncer(holdMs = 80) {
  const state = new Map();
  return (current, previous, now = Date.now()) => stabilize(state, current, previous, holdMs, now);
}

/**
 * 5) Simple debounce using per-finger internal state.
 *
 * A new key is only accepted after it has been present in the current reading
 * for `holdMs` milliseconds; until then the previous reading is kept.
 *
 * @param {{fingers:object, primary:?key}} keys current reading
 * @param {?{fingers:object, primary:?key}} prev previous (stable) reading
 * @param {number} holdMs stability time (ms)
 * @param {number} now current timestamp (defaults to Date.now())
 */
export function debounceKeys(keys, prev, holdMs = 80, now = Date.now()) {
  return stabilize(_state, keys, prev, holdMs, now);
}
