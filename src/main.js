// src/main.js — AR paper-piano flow: top-down camera (or local video file) +
// MediaPipe hands + homography-warped virtual keyboard + Web Audio.
// Pure ESM, no framework.

import { HandTracker } from './hand_tracker.js';
import {
  fitCover,
  toScreen,
  FINGERS,
  FINGER_ORDER,
  HAND_CONNECTIONS,
  createKeyDebouncer,
} from './detection.js';
import { KEYBOARD, buildLayout, keyAt, midiToNote } from './piano_map.js';
import { PianoSynth } from './audio.js';
import { computeHomography, applyH, invertH } from './homography.js';
import { PaperCalibration } from './calibration.js';
import { initI18n, t, getLang, setLang, applyToDom } from './i18n.js';
import { Vst3Bridge } from './vst3_bridge.js';

// ---------------------------------------------------------------------------
// DOM references (every lookup is guarded)
// ---------------------------------------------------------------------------
const video = document.getElementById('cam');
const canvas = document.getElementById('scene');
const ctx = canvas ? canvas.getContext('2d') : null;
const btnStart = document.getElementById('btn-start');
const btnStop = document.getElementById('btn-stop');
const btnCalibrate = document.getElementById('btn-calibrate');
const sensSlider = document.getElementById('sens');
const statusEl = document.getElementById('status');
const nowPlayingEl = document.getElementById('now-playing');
const langSelect = document.getElementById('lang-select');
const sourceSelect = document.getElementById('source-select');
const videoFileInput = document.getElementById('video-file');
const videoFileLabel = document.getElementById('video-file-label');
const btnSample = document.getElementById('btn-sample');
const trackingToggle = document.getElementById('toggle-tracking');
const btnVst3Connect = document.getElementById('btn-vst3-connect');
const btnVst3Scan = document.getElementById('btn-vst3-scan');
const vst3PluginSelect = document.getElementById('vst3-plugin-select');
const btnVst3Load = document.getElementById('btn-vst3-load');
const btnVst3Editor = document.getElementById('btn-vst3-editor');
const toggleVst3Use = document.getElementById('toggle-vst3-use');

// ---------------------------------------------------------------------------
// Global application state
// ---------------------------------------------------------------------------
const synth = new PianoSynth();
const layout = buildLayout(); // 807 x 156 keyboard layout

let tracker = null;   // HandTracker instance (created on start)
let stream = null;    // camera MediaStream
let rafId = null;     // requestAnimationFrame id
let running = false;  // frame source + loop active

// Frame source mode: 'camera' (getUserMedia) | 'video' (local file / sample).
let sourceMode = 'camera';
// Object URL of a picked file, or the bundled sample path.
let videoUrl = null;

// App state machine: 'idle' | 'ready' | 'calibrating' | 'playing'
let appState = 'idle';

// Homography: keyboard space (0..807, 0..156) <-> canvas pixels
let H = null;    // canvas -> keyboard
let invH = null; // keyboard -> canvas

// Calibration collector (created lazily so it picks up the current canvas size)
let calibration = null;

// Current status kept as {key, params} so it can be re-translated on language change
let currentStatus = { key: 'statusClickStart', params: {} };
let hasSoundingNotes = false;

// Per-hand state, keyed by a stable hand id (handedness label + index)
// value: { debouncer, prevStable, prevFingers: {fingerName: midi}, lastSeen }
const handStates = new Map();

// Per-finger palette for the fingertip dots
const FINGER_COLORS = {
  thumb: '#ff5252',
  index: '#ffd740',
  middle: '#69f0ae',
  ring: '#40c4ff',
  pinky: '#e040fb',
};

// ---------------------------------------------------------------------------
// i18n / status helpers
// ---------------------------------------------------------------------------
function setStatus(key, params = {}) {
  currentStatus = { key, params };
  applyStatus();
}

function applyStatus() {
  if (statusEl) statusEl.textContent = t(currentStatus.key, currentStatus.params);
}

function setNowPlaying(text) {
  if (nowPlayingEl) nowPlayingEl.textContent = text;
}

// ---------------------------------------------------------------------------
// Frame-source helpers (camera OR video file)
// ---------------------------------------------------------------------------

/** Shows/hides the video-file controls according to the active source mode. */
function setSourceUi() {
  const isVideo = sourceMode === 'video';
  if (videoFileLabel) videoFileLabel.hidden = !isVideo;
  if (btnSample) btnSample.hidden = !isVideo;
}

/** Stops and clears the camera MediaStream, if any. */
function stopCameraStream() {
  if (stream) {
    stream.getTracks().forEach((track) => track.stop());
    stream = null;
  }
}

/** Binds the <video> element to a local video file (looping) and plays it. */
async function bindVideoSource() {
  if (!video || !videoUrl) return;
  // The file wins over any camera stream.
  stopCameraStream();
  video.srcObject = null;
  video.loop = true;
  if (video.getAttribute('src') !== videoUrl) {
    video.src = videoUrl;
    video.load();
  }
  await video.play();
}

/** Binds the <video> element to a fresh getUserMedia stream and plays it. */
async function bindCameraSource() {
  stream = await navigator.mediaDevices.getUserMedia({
    video: { width: 1280, height: 720 },
    audio: false,
  });
  if (!video) return;
  video.loop = false;
  // Clear any file source left over from a previous video run.
  video.removeAttribute('src');
  video.srcObject = stream;
  await video.play();
}

/** True when the current environment can provide a camera. */
function hasCameraSupport() {
  return !(
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  );
}

/** Drops the per-source geometry (homography + calibration) and hand state. */
function resetGeometry() {
  releaseAllNotes();
  handStates.clear();
  H = null;
  invH = null;
  if (calibration) calibration.reset();
}

/** Creates + initializes the tracker and switches the app to the 'ready' state. */
async function initTrackerAndRun(statusKey) {
  tracker = new HandTracker(video);
  await tracker.init();

  // Reset per-run state.
  resizeCanvas();
  handStates.clear();
  H = null;
  invH = null;
  if (calibration) calibration.reset();

  running = true;
  appState = 'ready';
  if (btnCalibrate) btnCalibrate.disabled = false;
  setStatus(statusKey);
  setNowPlaying(t('nowPlayingNone'));
  rafId = requestAnimationFrame(frame);
}

/** Partial cleanup shared by both start branches. */
function handleStartFailure(err) {
  console.error('[main] failed to start:', err);
  setStatus('statusError', { message: err && err.message ? err.message : String(err) });
  if (sourceMode === 'video') {
    if (video) video.pause();
  } else {
    stopCameraStream();
    if (video) video.srcObject = null;
  }
  if (tracker) {
    try { tracker.close(); } catch (_) { /* ignore */ }
    tracker = null;
  }
  running = false;
  appState = 'idle';
  if (btnStart) btnStart.disabled = false;
  if (btnStop) btnStop.disabled = true;
  if (btnCalibrate) btnCalibrate.disabled = true;
}

/** Re-binds the active frame source while a run is in progress. */
async function rebindActiveSource() {
  if (!running) return;
  resetGeometry();
  appState = 'ready';
  setNowPlaying(t('nowPlayingNone'));
  try {
    if (sourceMode === 'video') {
      if (!videoUrl) {
        setStatus('statusNeedVideo');
        return;
      }
      await bindVideoSource();
      setStatus('statusVideoReady');
    } else {
      await bindCameraSource();
      setStatus('statusNeedCalibration');
    }
  } catch (err) {
    console.error('[main] failed to switch source:', err);
    stop();
    setStatus('statusError', { message: err && err.message ? err.message : String(err) });
  }
}

// ---------------------------------------------------------------------------
// Canvas sizing (1:1 with the element's CSS box)
// ---------------------------------------------------------------------------
function resizeCanvas() {
  if (!canvas) return;
  const w = canvas.clientWidth || 960;
  const h = canvas.clientHeight || 540;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  // If we are not mid-collection, drop the calibration so it is recreated with
  // the new backing-store size on the next begin().
  if (calibration && calibration.state !== 'collecting') {
    calibration = null;
  }
}

// ---------------------------------------------------------------------------
// Sensitivity -> debounce hold time
// ---------------------------------------------------------------------------
function holdMsFromSlider() {
  const sens = sensSlider ? Number(sensSlider.value) : 0.5; // 0..1
  return 40 + (1 - sens) * 120; // high sensitivity => short debounce
}

function rebuildDebouncers() {
  const holdMs = holdMsFromSlider();
  for (const st of handStates.values()) {
    st.debouncer = createKeyDebouncer(holdMs);
  }
}

// ---------------------------------------------------------------------------
// Drawing helpers
// ---------------------------------------------------------------------------

/** Draws the video in object-fit: cover mode, NOT mirrored. */
function drawVideoCover(videoEl, cw, ch) {
  if (!videoEl) return;
  const vw = videoEl.videoWidth;
  const vh = videoEl.videoHeight;
  if (!vw || !vh) return; // frame not available yet
  const { drawW, drawH, offX, offY } = fitCover(vw, vh, cw, ch);
  ctx.drawImage(videoEl, offX, offY, drawW, drawH);
}

/** Draws numbered circle markers at the collected calibration points. */
function drawCalibrationMarkers() {
  if (!calibration) return;
  const pts = calibration.points;
  ctx.save();
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    ctx.beginPath();
    ctx.arc(p.x, p.y, 16, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,140,0,0.85)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), p.x, p.y);
  }
  ctx.restore();
}

/** Maps one keyboard-space key rect to a canvas quad and fills/strokes it. */
function drawKeyQuad(key, isBlack, sounding) {
  const corners = [
    applyH(invH, key.x, key.y),
    applyH(invH, key.x + key.w, key.y),
    applyH(invH, key.x + key.w, key.y + key.h),
    applyH(invH, key.x, key.y + key.h),
  ];
  for (const c of corners) {
    if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) return;
  }

  const pressed = sounding.has(key.midi);
  ctx.beginPath();
  ctx.moveTo(corners[0].x, corners[0].y);
  for (let i = 1; i < 4; i++) ctx.lineTo(corners[i].x, corners[i].y);
  ctx.closePath();

  if (pressed) {
    ctx.fillStyle = 'rgba(255,140,0,0.8)';
  } else if (isBlack) {
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
  }
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.stroke();

  if (pressed) {
    const cx = (corners[0].x + corners[1].x + corners[2].x + corners[3].x) / 4;
    const cy = (corners[0].y + corners[1].y + corners[2].y + corners[3].y) / 4;
    ctx.save();
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 4;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(key.note, cx, cy);
    ctx.restore();
  }
}

/** Draws the whole virtual keyboard warped onto the paper via invH. */
function drawWarpedKeyboard(sounding) {
  if (!invH) return;
  ctx.save();
  for (const key of layout.white) drawKeyQuad(key, false, sounding);
  for (const key of layout.black) drawKeyQuad(key, true, sounding);
  ctx.restore();
}

/** Draws small fingertip dots so the user can see the tracking. */
function drawFingertips(dots) {
  ctx.save();
  for (const d of dots) {
    ctx.beginPath();
    ctx.arc(d.x, d.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = d.color;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Debug overlay: draws the raw hand tracking for every detected hand,
 * REGARDLESS of whether a fingertip maps onto a key.
 *
 * For each hand:
 *   1) the 21-landmark skeleton (connection lines from HAND_CONNECTIONS);
 *   2) a small white dot at every landmark;
 *   3) the five colored fingertip dots (always, even off-key).
 *
 * @param {Array<{label:string, pts:Array<{x:number,y:number}>}>} screenHands
 */
function drawHandOverlay(screenHands) {
  if (!Array.isArray(screenHands) || screenHands.length === 0) return;
  ctx.save();
  for (const hand of screenHands) {
    const pts = hand && hand.pts;
    if (!Array.isArray(pts)) continue;

    // 1) Skeleton connection lines.
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(0,229,255,0.9)';
    for (const pair of HAND_CONNECTIONS) {
      const a = pts[pair[0]];
      const b = pts[pair[1]];
      if (!a || !b) continue;
      if (!Number.isFinite(a.x) || !Number.isFinite(a.y)) continue;
      if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) continue;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // 2) Joint dots at every landmark.
    for (const p of pts) {
      if (!p) continue;
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.stroke();
    }

    // 3) Fingertip dots — always drawn, even when not over a key.
    for (const name of FINGER_ORDER) {
      const p = pts[FINGERS[name]];
      if (!p) continue;
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
      ctx.fillStyle = FINGER_COLORS[name] || '#ffffff';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.stroke();
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Hand helpers
// ---------------------------------------------------------------------------

/** Extracts a stable handedness label from a detection result. */
function handednessLabel(hand) {
  const hd = hand && hand.handedness;
  if (!hd) return 'Unknown';
  if (typeof hd === 'string') return hd;
  if (Array.isArray(hd)) return handednessLabel({ handedness: hd[0] });
  if (typeof hd === 'object') {
    return hd.categoryName || hd.label || hd.displayName || 'Unknown';
  }
  return String(hd);
}

/**
 * Processes all detected hands: maps fingertips to keys through the
 * homography, debounces per finger, drives noteOn/noteOff, and returns:
 *   - `dots`: fingertip dots for the fingers that mapped onto a key;
 *   - `sounding`: the set of currently sounding notes (midi numbers);
 *   - `screenHands`: for every processed hand, its handedness label and the
 *     full array of landmarks mapped to canvas pixels (used by the raw
 *     tracking debug overlay, regardless of key mapping).
 *
 * @param {Array} hands detection results
 * @param {number} videoW source video width
 * @param {number} videoH source video height
 * @param {number} cw canvas width
 * @param {number} ch canvas height
 * @param {number} now current timestamp
 * @returns {{dots:Array<{x:number,y:number,color:string}>,
 *            sounding:Set<number>,
 *            screenHands:Array<{label:string, pts:Array<{x:number,y:number}>}>}}
 */
function processHands(hands, videoW, videoH, cw, ch, now) {
  const seenIds = new Set();
  const labelCounts = new Map();
  const dots = [];
  const sounding = new Set();
  const screenHands = [];

  for (const hand of hands) {
    const label = handednessLabel(hand);
    const idx = labelCounts.get(label) || 0;
    labelCounts.set(label, idx + 1);
    const id = `${label}#${idx}`;
    seenIds.add(id);

    let st = handStates.get(id);
    if (!st) {
      st = {
        debouncer: createKeyDebouncer(holdMsFromSlider()),
        prevStable: null,
        prevFingers: {},
        lastSeen: now,
      };
      handStates.set(id, st);
    }
    st.lastSeen = now;

    const landmarks = hand.landmarks || [];
    const pts = toScreen(landmarks, videoW, videoH, cw, ch, false);

    // Raw tracking data for the debug overlay (independent of key mapping).
    screenHands.push({ label, pts });

    // Build the per-finger key reading through the homography.
    const fingers = {};
    for (const name of FINGER_ORDER) {
      const p = pts[FINGERS[name]];
      let key = null;
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y) && H) {
        const kbd = applyH(H, p.x, p.y);
        if (
          Number.isFinite(kbd.x) && Number.isFinite(kbd.y) &&
          kbd.x >= 0 && kbd.x <= KEYBOARD.width &&
          kbd.y >= 0 && kbd.y <= KEYBOARD.height
        ) {
          key = keyAt(layout, kbd.x, kbd.y);
        }
      }
      fingers[name] = key;
      if (key && p) {
        dots.push({ x: p.x, y: p.y, color: FINGER_COLORS[name] || '#ffffff' });
      }
    }
    const reading = { fingers, primary: fingers.index };

    // Per-hand debouncing.
    const debounced = st.debouncer(reading, st.prevStable, now);
    st.prevStable = debounced;

    // Compare stable vs previous stable per finger; play note changes.
    for (const name of FINGER_ORDER) {
      const newKey = debounced.fingers[name];
      const newMidi = newKey ? newKey.midi : null;
      const prevMidi = st.prevFingers[name] ?? null;
      if (newMidi !== prevMidi) {
        if (prevMidi != null) { synth.noteOff(prevMidi); vst3Note(prevMidi, false); }
        if (newMidi != null) { synth.noteOn(newMidi); vst3Note(newMidi, true); }
        if (newMidi != null) st.prevFingers[name] = newMidi;
        else delete st.prevFingers[name];
      }
    }

    // Collect sounding notes for display.
    for (const name of FINGER_ORDER) {
      const m = st.prevFingers[name];
      if (m != null) sounding.add(m);
    }
  }

  // Hands not seen for more than 1s: release their notes and drop their state.
  for (const [id, st] of Array.from(handStates.entries())) {
    if (!seenIds.has(id) && now - st.lastSeen > 1000) {
      for (const name of FINGER_ORDER) {
        const m = st.prevFingers[name];
        if (m != null) synth.noteOff(m);
      }
      handStates.delete(id);
    }
  }

  return { dots, sounding, screenHands };
}

/** Turns off every note currently held by any tracked hand. */
function releaseAllNotes() {
  for (const st of handStates.values()) {
    for (const name of FINGER_ORDER) {
      const m = st.prevFingers[name];
      if (m != null) { synth.noteOff(m); vst3Note(m, false); }
    }
    st.prevFingers = {};
  }
  hasSoundingNotes = false;
}

// ---------------------------------------------------------------------------
// Calibration
// ---------------------------------------------------------------------------
function getCalibration() {
  if (!calibration) {
    calibration = new PaperCalibration({
      canvasW: canvas ? canvas.width : 960,
      canvasH: canvas ? canvas.height : 540,
      onComplete: handleCalibrationComplete,
    });
  }
  return calibration;
}

function startCalibration() {
  if (!running) return;
  getCalibration().begin();
  appState = 'calibrating';
  setStatus('statusCalibrating');
}

function handleCalibrationComplete(points) {
  try {
    H = computeHomography(points, [
      { x: 0, y: 0 },
      { x: KEYBOARD.width, y: 0 },
      { x: KEYBOARD.width, y: KEYBOARD.height },
      { x: 0, y: KEYBOARD.height },
    ]);
    invH = invertH(H);
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    setStatus('statusError', { message });
    // Stay in calibration: restart the corner collection.
    if (calibration) {
      calibration.reset();
      calibration.begin();
    }
    return;
  }
  appState = 'playing';
  setStatus('statusPlaying');
}

// ---------------------------------------------------------------------------
// Render loop
// ---------------------------------------------------------------------------
function frame() {
  rafId = requestAnimationFrame(frame);
  if (!running || !ctx || !canvas) return;

  const cw = canvas.width;
  const ch = canvas.height;
  const videoW = video ? video.videoWidth || 1280 : 1280;
  const videoH = video ? video.videoHeight || 720 : 720;
  const now = performance.now();

  ctx.clearRect(0, 0, cw, ch);
  drawVideoCover(video, cw, ch);

  if (appState === 'calibrating') {
    drawCalibrationMarkers();
    return;
  }

  if (appState !== 'playing' || !H || !invH || !tracker) return;

  // Detection (same looping pattern as before; normalize single/array result).
  let hands = [];
  try {
    const result = tracker.detect(now);
    if (result) hands = Array.isArray(result) ? result : [result];
  } catch (err) {
    console.error('[main] detection error:', err);
  }

  const { dots, sounding, screenHands } = processHands(hands, videoW, videoH, cw, ch, now);

  drawWarpedKeyboard(sounding);

  // Debug overlay ON: raw skeleton + all fingertips (even off-key).
  // Debug overlay OFF: previous behavior (dots only over keys).
  if (trackingToggle && trackingToggle.checked) {
    drawHandOverlay(screenHands);
  } else {
    drawFingertips(dots);
  }

  hasSoundingNotes = sounding.size > 0;
  if (hasSoundingNotes) {
    const names = Array.from(sounding).sort((a, b) => a - b).map(midiToNote);
    setNowPlaying(names.join(', '));
  } else {
    setNowPlaying(t('nowPlayingNone'));
  }
}

// ---------------------------------------------------------------------------
// VST3 host bridge (optional; the app falls back to the built-in synth)
// ---------------------------------------------------------------------------
const vst3 = new Vst3Bridge();
let vst3Enabled = false;   // user opted to route notes to the VST3 instrument
let vst3HasPlugin = false; // a VST3 instrument is loaded

/** Updates the VST3 toolbar controls to match the current state. */
function updateVst3Ui() {
  if (btnVst3Scan) btnVst3Scan.disabled = !vst3.connected;
  if (vst3PluginSelect) vst3PluginSelect.disabled = !vst3.connected || vst3.plugins.length === 0;
  if (btnVst3Load) btnVst3Load.disabled = !vst3.connected || !vst3PluginSelect || vst3PluginSelect.value === '';
  if (btnVst3Editor) btnVst3Editor.disabled = !vst3HasPlugin;
  if (toggleVst3Use) {
    toggleVst3Use.disabled = !vst3HasPlugin;
    if (!vst3HasPlugin) toggleVst3Use.checked = false;
  }
  if (btnVst3Connect) btnVst3Connect.textContent = vst3.connected ? t('vst3Disconnect') : t('vst3Connect');
}

/** Repopulates the plugin <select> from the latest scan. */
function refreshVst3Select() {
  if (!vst3PluginSelect) return;
  vst3PluginSelect.innerHTML = '';
  for (const p of vst3.plugins) {
    const opt = document.createElement('option');
    opt.value = String(p.id);
    opt.textContent = `${p.name} (${p.vendor})${p.isInstrument ? ' *' : ''}`;
    vst3PluginSelect.appendChild(opt);
  }
}

/** Wires the bridge events to UI + note routing. Called once at startup. */
function initVst3Bridge() {
  vst3.on('scan', (plugins) => {
    refreshVst3Select();
    updateVst3Ui();
    setStatus(plugins.length ? 'vst3PluginsFound' : 'vst3NoPlugins', { count: plugins.length });
  });
  vst3.on('loaded', (info) => {
    vst3HasPlugin = true;
    vst3Enabled = true;
    if (toggleVst3Use) toggleVst3Use.checked = true;
    updateVst3Ui();
    setStatus('vst3Loaded', { name: info.name || '' });
  });
  vst3.on('closed', () => {
    vst3HasPlugin = false;
    vst3Enabled = false;
    updateVst3Ui();
    setStatus('vst3PluginClosed');
  });
  vst3.on('editor', (msg) => {
    if (msg.state === 'unavailable') setStatus('vst3EditorUnavailable');
  });
  vst3.on('error', (msg) => {
    setStatus('vst3HostError', { message: msg.message || '' });
  });
  vst3.on('disconnected', () => {
    vst3.connected = false;
    updateVst3Ui();
  });

  if (btnVst3Connect) {
    btnVst3Connect.addEventListener('click', async () => {
      if (vst3.connected) {
        vst3.close();
        vst3.connected = false;
        updateVst3Ui();
        setStatus('vst3HostDisconnected');
        return;
      }
      // Disable all VST3 controls while connecting so the user cannot
      // trigger actions on a half-open bridge.
      btnVst3Connect.disabled = true;
      if (btnVst3Scan) btnVst3Scan.disabled = true;
      if (vst3PluginSelect) vst3PluginSelect.disabled = true;
      if (btnVst3Load) btnVst3Load.disabled = true;
      if (btnVst3Editor) btnVst3Editor.disabled = true;
      if (toggleVst3Use) toggleVst3Use.disabled = true;
      setStatus('vst3HostConnecting');
      const ok = await vst3.connect();
      vst3.connected = ok;
      if (ok) {
        setStatus('vst3HostConnected');
        vst3.scan();
      } else {
        setStatus('vst3HostDisconnected');
      }
      // Re-enable / update all controls based on the new connection state.
      btnVst3Connect.disabled = false;
      updateVst3Ui();
    });
  }
  if (btnVst3Scan) btnVst3Scan.addEventListener('click', () => vst3.scan());
  if (vst3PluginSelect) {
    vst3PluginSelect.addEventListener('change', updateVst3Ui);
  }
  if (btnVst3Load) {
    btnVst3Load.addEventListener('click', () => {
      if (!vst3PluginSelect || vst3PluginSelect.value === '') return;
      const id = Number(vst3PluginSelect.value);
      const plugin = vst3.plugins.find((p) => p.id === id);
      if (plugin) vst3.load(plugin.path);
    });
  }
  if (btnVst3Editor) {
    btnVst3Editor.addEventListener('click', () => vst3.setEditor(true));
  }
  if (toggleVst3Use) {
    toggleVst3Use.addEventListener('change', () => {
      vst3Enabled = toggleVst3Use.checked && vst3HasPlugin;
    });
  }
  updateVst3Ui();
}

/** Routes a note-on/off to the VST3 instrument when enabled. */
function vst3Note(midi, gate) {
  if (vst3Enabled && vst3HasPlugin) vst3.note(midi, gate);
}

// ---------------------------------------------------------------------------
// Start / Stop
// ---------------------------------------------------------------------------
async function start() {
  if (running) return;

  // --- Video-file mode: no camera, no secure-context requirement. ---
  if (sourceMode === 'video') {
    if (!videoUrl) {
      setStatus('statusNeedVideo');
      return;
    }
    if (btnStart) btnStart.disabled = true;
    if (btnStop) btnStop.disabled = false;
    setStatus('statusStarting');
    try {
      // 1) Audio: requires a user gesture.
      await synth.resume();
      // 2) Video file.
      await bindVideoSource();
      // 3) Tracker + run.
      await initTrackerAndRun('statusVideoReady');
    } catch (err) {
      handleStartFailure(err);
    }
    return;
  }

  // --- Camera mode: unchanged behavior. ---

  // Secure-context guard.
  if (!hasCameraSupport()) {
    setStatus('statusInsecureContext');
    return;
  }

  if (btnStart) btnStart.disabled = true;
  if (btnStop) btnStop.disabled = false;
  setStatus('statusStarting');

  try {
    // 1) Audio: requires a user gesture.
    await synth.resume();
    // 2) Camera.
    await bindCameraSource();
    // 3) Tracker + run.
    await initTrackerAndRun('statusNeedCalibration');
  } catch (err) {
    handleStartFailure(err);
  }
}

function stop() {
  if (!running && !stream && !tracker) return;

  running = false;
  if (rafId != null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }

  releaseAllNotes();

  if (tracker) {
    try { tracker.close(); } catch (_) { /* ignore */ }
    tracker = null;
  }

  if (sourceMode === 'video') {
    // Keep the file source so a restart is instant.
    if (video) video.pause();
  } else {
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
    }
    if (video) video.srcObject = null;
  }

  handStates.clear();
  H = null;
  invH = null;
  if (calibration) calibration.reset();

  appState = 'idle';
  if (ctx && canvas) ctx.clearRect(0, 0, canvas.width, canvas.height);

  setNowPlaying(t('nowPlayingNone'));
  setStatus('statusCameraOff');
  if (btnStart) btnStart.disabled = false;
  if (btnStop) btnStop.disabled = true;
  if (btnCalibrate) btnCalibrate.disabled = true;
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------
if (btnStart) btnStart.addEventListener('click', start);
if (btnStop) btnStop.addEventListener('click', stop);
if (btnCalibrate) btnCalibrate.addEventListener('click', startCalibration);

// Frame-source selector: camera OR video file.
if (sourceSelect) {
  sourceSelect.addEventListener('change', () => {
    sourceMode = sourceSelect.value === 'video' ? 'video' : 'camera';
    setSourceUi();
    // The geometry is per-source: drop the calibration and re-bind the media.
    if (running) rebindActiveSource();
  });
}

// Local video file picker.
if (videoFileInput) {
  videoFileInput.addEventListener('change', () => {
    const file = videoFileInput.files && videoFileInput.files[0];
    if (!file) return;
    if (videoUrl && videoUrl.startsWith('blob:')) {
      URL.revokeObjectURL(videoUrl);
    }
    videoUrl = URL.createObjectURL(file);
    sourceMode = 'video';
    if (sourceSelect) sourceSelect.value = 'video';
    setSourceUi();
    // New geometry: re-bind and require calibration again.
    if (running) rebindActiveSource();
  });
}

// Bundled sample video.
if (btnSample) {
  btnSample.addEventListener('click', () => {
    if (videoUrl && videoUrl.startsWith('blob:')) {
      URL.revokeObjectURL(videoUrl);
    }
    videoUrl = 'assets/hands_demo.mp4';
    sourceMode = 'video';
    if (sourceSelect) sourceSelect.value = 'video';
    setSourceUi();
    if (running) rebindActiveSource();
    // Otherwise the user simply clicks Start.
  });
}

// Canvas click: collect calibration corners while calibrating.
if (canvas) {
  canvas.addEventListener('click', (e) => {
    if (appState !== 'calibrating' || !calibration) return;
    const rect = canvas.getBoundingClientRect();
    calibration.click(e.clientX, e.clientY, rect);
  });
}

// Sensitivity slider -> debounce holdMs (recreate debouncers).
if (sensSlider) {
  sensSlider.addEventListener('input', rebuildDebouncers);
}

// Keep the canvas backing store in sync with its CSS box.
window.addEventListener('resize', resizeCanvas);

// Language selector.
if (langSelect) {
  langSelect.value = getLang();
  langSelect.addEventListener('change', () => {
    setLang(langSelect.value);
    applyToDom();
    applyStatus();
    if (!running || appState !== 'playing' || !hasSoundingNotes) {
      setNowPlaying(t('nowPlayingNone'));
    }
  });
}

// ---------------------------------------------------------------------------
// Initial UI state
// ---------------------------------------------------------------------------
initI18n();
applyToDom();
setSourceUi();
initVst3Bridge();
resizeCanvas();
setStatus('statusClickStart');
setNowPlaying(t('nowPlayingNone'));
if (btnStop) btnStop.disabled = true;
if (btnCalibrate) btnCalibrate.disabled = true;
