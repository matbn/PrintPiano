/**
 * Paper calibration module.
 *
 * UI-agnostic collector for the 4 corners of a printed piano keyboard shown in
 * a top-down camera feed. The main loop renders markers/instructions; this
 * module only converts client coordinates to canvas backing-store pixels and
 * stores them.
 *
 * Pure ESM, standalone (no imports), no DOM access at import time.
 */

/** Corner collection order: top-left, top-right, bottom-right, bottom-left. */
export const CORNER_ORDER = ['tl', 'tr', 'br', 'bl'];

export class PaperCalibration {
  /**
   * @param {object} options
   * @param {number} options.canvasW  Canvas backing-store width (px).
   * @param {number} options.canvasH  Canvas backing-store height (px).
   * @param {(points: Array<{x:number,y:number}>) => void} [options.onComplete]
   *        Called once with the 4 collected points (in CORNER_ORDER) when the
   *        fourth click arrives.
   */
  constructor({ canvasW, canvasH, onComplete } = {}) {
    this._canvasW = canvasW;
    this._canvasH = canvasH;
    this._onComplete = typeof onComplete === 'function' ? onComplete : null;
    this._state = 'idle';
    this._points = [];
  }

  /** @returns {'idle'|'collecting'|'done'} */
  get state() {
    return this._state;
  }

  /** @returns {Array<{x:number,y:number}>} Collected points so far (a copy). */
  get points() {
    return this._points.map((p) => ({ x: p.x, y: p.y }));
  }

  /** Start (or restart) the collection: clear points, state -> 'collecting'. */
  begin() {
    this._points = [];
    this._state = 'collecting';
  }

  /** Abort: clear points, state -> 'idle'. */
  reset() {
    this._points = [];
    this._state = 'idle';
  }

  /**
   * Convert a client-space click to canvas backing pixels and store it.
   * Ignored unless the state is 'collecting'.
   *
   * @param {number} clientX
   * @param {number} clientY
   * @param {{left:number, top:number, width:number, height:number}} rect
   *        DOMRect-like bounding box of the canvas element in CSS pixels.
   * @returns {string|null} The corner name that was just collected, or null.
   */
  click(clientX, clientY, rect) {
    if (this._state !== 'collecting') return null;
    if (!rect || !rect.width || !rect.height) return null;

    const scaleX = this._canvasW / rect.width;
    const scaleY = this._canvasH / rect.height;
    const x = (clientX - rect.left) * scaleX;
    const y = (clientY - rect.top) * scaleY;

    this._points.push({ x, y });

    if (this._points.length >= CORNER_ORDER.length) {
      this._state = 'done';
      const snapshot = this.points;
      if (this._onComplete) this._onComplete(snapshot);
    }

    return CORNER_ORDER[this._points.length - 1] ?? null;
  }

  /** @returns {string|null} Corner currently being collected, or null. */
  nextCorner() {
    if (this._state !== 'collecting') return null;
    return CORNER_ORDER[this._points.length] ?? null;
  }
}
