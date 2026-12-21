/**
 * src/hand_tracker.js
 *
 * Thin wrapper around MediaPipe Tasks Vision (HandLandmarker).
 * Responsibilities:
 *   - load the `.task` model and the WASM runtime (everything served locally);
 *   - instantiate the landmarker in VIDEO mode;
 *   - translate the raw MediaPipe result into a simple format
 *     used by the UI: [{ landmarks: [{x, y}, ...21], handedness, score }].
 *
 * Notes:
 *   - landmarks come normalized (0..1) relative to the video frame;
 *   - z exists as well, but the UI only draws x/y on its own canvas;
 *   - DrawingUtils is intentionally NOT used (the UI draws on its own).
 */

import { FilesetResolver, HandLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';

/** Relative paths — the app runs on http://localhost (static files). */
const WASM_BASE_PATH = '../vendor/mediapipe/wasm';
const MODEL_PATH = '../vendor/models/hand_landmarker.task';

/** Indices of the landmarks of interest (0=fist, 4=thumb, 8=index, ...). */
export const HAND_LANDMARKS = {
  WRIST: 0,
  THUMB_TIP: 4,
  INDEX_TIP: 8,
  MIDDLE_TIP: 12,
  RING_TIP: 16,
  PINKY_TIP: 20,
};

export class HandTracker {
  /**
   * @param {HTMLVideoElement} videoEl <video> element already with stream/src attached.
   */
  constructor(videoEl) {
    if (!videoEl) {
      throw new Error('HandTracker: the <video> element must be provided.');
    }
    this.video = videoEl;

    /** @type {HandLandmarker|null} */
    this.landmarker = null;

    // In VIDEO mode the timestamp must be strictly increasing;
    // we keep the last value so we never repeat/go backwards.
    this._lastTimestamp = -1;
  }

  /** true once the model has been loaded. */
  get isReady() {
    return this.landmarker !== null;
  }

  /**
   * Downloads the model, resolves the WASM fileset and creates the HandLandmarker.
   * Idempotent: repeated calls do not recreate the landmarker.
   * @returns {Promise<HandLandmarker>}
   */
  async init() {
    if (this.landmarker) return this.landmarker;

    // 1) Binary model (.task) -> Uint8Array
    let modelBuffer;
    try {
      const resp = await fetch(MODEL_PATH);
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} ${resp.statusText}`);
      }
      modelBuffer = new Uint8Array(await resp.arrayBuffer());
      if (modelBuffer.byteLength === 0) {
        throw new Error('empty model file');
      }
    } catch (err) {
      throw new Error(
        `HandTracker.init(): failed to load the model at "${MODEL_PATH}" (${err.message}).`
      );
    }

    // 2) Fileset for the WASM runtime (vision_wasm_internal.js / .wasm)
    let fileset;
    try {
      fileset = await FilesetResolver.forVisionTasks(WASM_BASE_PATH);
    } catch (err) {
      throw new Error(
        `HandTracker.init(): failed to resolve the WASM runtime at "${WASM_BASE_PATH}" (${err.message}).`
      );
    }

    // 3) Instantiate the landmarker.
    //    If the bundle does not accept modelAssetBuffer, we fall back to modelAssetPath.
    const baseOptions =
      modelBuffer.byteLength > 0
        ? { modelAssetBuffer: modelBuffer }
        : { modelAssetPath: MODEL_PATH };

    try {
      this.landmarker = await HandLandmarker.createFromOptions(fileset, {
        baseOptions,
        numHands: 2,
        runningMode: 'VIDEO',
        minHandDetectionConfidence: 0.5,
        minHandTrackingConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
      });
    } catch (err) {
      this.landmarker = null;
      throw new Error(`HandTracker.init(): failed to create the HandLandmarker (${err.message}).`);
    }

    return this.landmarker;
  }

  /**
   * Detects hands in the current video frame.
   * @param {number} [timestampMs] frame timestamp (ms). If omitted, uses performance.now().
   * @returns {Array<{landmarks: Array<{x:number,y:number}>, handedness: 'Left'|'Right', score: number}>}
   */
  detect(timestampMs) {
    if (!this.landmarker) {
      throw new Error('HandTracker.detect(): call init() before detecting.');
    }

    // Video without data yet (readyState < HAVE_CURRENT_DATA) -> nothing to do.
    if (!this.video || this.video.readyState < 2 || this.video.videoWidth === 0) {
      return [];
    }

    // Ensures an increasing timestamp (VIDEO mode requirement).
    let ts = Number.isFinite(timestampMs) ? timestampMs : performance.now();
    if (ts <= this._lastTimestamp) {
      ts = this._lastTimestamp + 1;
    }
    this._lastTimestamp = ts;

    let result;
    try {
      result = this.landmarker.detectForVideo(this.video, ts);
    } catch (err) {
      throw new Error(`HandTracker.detect(): error in detectForVideo (${err.message}).`);
    }

    if (!result || !Array.isArray(result.landmarks) || result.landmarks.length === 0) {
      return [];
    }

    const hands = [];
    for (let i = 0; i < result.landmarks.length; i++) {
      const points = result.landmarks[i];
      if (!Array.isArray(points) || points.length === 0) continue;

      // handedness[i][0] = { categoryName: 'Left'|'Right', score: 0..1 }
      const category = result.handedness && result.handedness[i] && result.handedness[i][0];
      const rawName = category ? category.categoryName : undefined;

      hands.push({
        // Only normalized x/y (0..1); z is discarded.
        landmarks: points.map((p) => ({ x: p.x, y: p.y })),
        handedness: rawName === 'Left' || rawName === 'Right' ? rawName : 'Left',
        score: category && typeof category.score === 'number' ? category.score : 0,
      });
    }

    return hands;
  }

  /** Releases the landmarker resources (WASM/GPU). May be called more than once. */
  close() {
    if (!this.landmarker) return;
    try {
      if (typeof this.landmarker.close === 'function') {
        this.landmarker.close();
      }
    } catch (err) {
      // Not critical: the GC takes care of the rest.
      console.warn('HandTracker.close(): error while releasing the landmarker:', err);
    } finally {
      this.landmarker = null;
      this._lastTimestamp = -1;
    }
  }
}

export default HandTracker;
