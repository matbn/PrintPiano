// src/vst3_bridge.js — client for the native PrintPiano VST3 host.
//
// The browser cannot load VST3 plug-ins directly (they are native Windows/macOS
// code). Instead, a small native host process (native/vst3host) loads the
// user's plug-ins and exposes them over a local WebSocket using a JSON
// protocol. This module is that browser-side client: it connects to the host,
// lists/scans plug-ins, loads one, routes MIDI note events from the paper keys
// to the loaded instrument, and can open the plug-in's native editor window.
//
// Pure ESM, no dependencies. The host is optional: when it is not running the
// app keeps using the built-in Web Audio synthesizer.
//
// Protocol (mirrors native/vst3host/include/protocol.h):
//   client -> host: hello, scan, load, close, note, param, editor
//   host -> client: hello, scan, loaded, closed, param, editor, error

const DEFAULT_HOST = 'ws://127.0.0.1:8765';

/**
 * Minimal WebSocket client for the VST3 host.
 *
 * Events are delivered through an EventEmitter-like callback map:
 *   bridge.on('scan', (plugins) => ...)
 *   bridge.on('loaded', (info) => ...)
 *   bridge.on('note-state', ...) etc.
 */
export class Vst3Bridge {
  /**
   * @param {object} [opts]
   * @param {string} [opts.url] host WebSocket URL (default ws://127.0.0.1:8765)
   */
  constructor(opts = {}) {
    this.url = opts.url || DEFAULT_HOST;
    this.ws = null;
    this.connected = false;
    /** @type {Map<string, Array<Function>>} event -> listeners */
    this.listeners = new Map();
    /** @type {Array<object>} last scan result */
    this.plugins = [];
    /** @type {object|null} currently loaded plug-in info */
    this.loaded = null;
    /** Reconnect backoff timer. */
    this._retryTimer = null;
    this._retryDelay = 1000;
    this._closedByUser = false;
  }

  // --- event emitter -------------------------------------------------------

  /** Registers a listener for an event; returns an unsubscribe function. */
  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, []);
    this.listeners.get(event).push(fn);
    return () => this.off(event, fn);
  }

  /** Removes a listener. */
  off(event, fn) {
    const list = this.listeners.get(event);
    if (!list) return;
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }

  /** Emits an event to all its listeners. */
  _emit(event, payload) {
    const list = this.listeners.get(event);
    if (!list) return;
    for (const fn of list.slice()) {
      try {
        fn(payload);
      } catch (_) {
        /* a listener error must not break the bridge */
      }
    }
  }

  // --- connection ----------------------------------------------------------

  /**
   * Opens the WebSocket to the host. Resolves once connected, rejects on a
   * short timeout. Does not throw when the host is absent — the caller can
   * decide whether VST3 support is mandatory.
   * @returns {Promise<boolean>} true if connected
   */
  connect(timeoutMs = 1500) {
    this._closedByUser = false;
    return new Promise((resolve) => {
      let settled = false;
      let ws;
      try {
        ws = new WebSocket(this.url);
      } catch (_) {
        resolve(false);
        return;
      }
      this.ws = ws;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try { ws.close(); } catch (_) { /* ignore */ }
          resolve(false);
        }
      }, timeoutMs);

      ws.onopen = () => {
        clearTimeout(timer);
        this.connected = true;
        this._retryDelay = 1000;
        this._send({ type: 'hello', client: 'printpiano' });
        if (!settled) {
          settled = true;
          resolve(true);
        }
      };

      ws.onmessage = (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch (_) {
          return;
        }
        this._handleMessage(msg);
      };

      ws.onclose = () => {
        clearTimeout(timer);
        this.connected = false;
        this.ws = null;
        if (!settled) {
          settled = true;
          resolve(false);
        }
        this._emit('disconnected');
        if (!this._closedByUser) this._scheduleRetry();
      };

      ws.onerror = () => {
        // onclose will follow; nothing else to do here.
      };
    });
  }

  /** Closes the connection for good (no auto-reconnect). */
  close() {
    this._closedByUser = true;
    if (this._retryTimer) {
      clearTimeout(this._retryTimer);
      this._retryTimer = null;
    }
    if (this.ws) {
      try { this.ws.close(); } catch (_) { /* ignore */ }
      this.ws = null;
    }
    this.connected = false;
  }

  /** Schedules an automatic reconnect with exponential backoff (max 8s). */
  _scheduleRetry() {
    if (this._retryTimer) return;
    this._retryTimer = setTimeout(() => {
      this._retryTimer = null;
      if (!this._closedByUser) this.connect();
    }, this._retryDelay);
    this._retryDelay = Math.min(this._retryDelay * 2, 8000);
  }

  // --- messaging -----------------------------------------------------------

  /** Sends a JSON message if connected; returns false otherwise. */
  _send(obj) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    try {
      this.ws.send(JSON.stringify(obj));
      return true;
    } catch (_) {
      return false;
    }
  }

  /** Routes a host message to the matching event + internal state. */
  _handleMessage(msg) {
    switch (msg.type) {
      case 'hello':
        this._emit('hello', msg);
        break;
      case 'scan':
        this.plugins = Array.isArray(msg.plugins) ? msg.plugins : [];
        this._emit('scan', this.plugins);
        break;
      case 'loaded':
        this.loaded = msg;
        this._emit('loaded', msg);
        break;
      case 'closed':
        if (this.loaded && this.loaded.id === msg.id) this.loaded = null;
        this._emit('closed', msg);
        break;
      case 'param':
        this._emit('param', msg);
        break;
      case 'editor':
        this._emit('editor', msg);
        break;
      case 'error':
        this._emit('error', msg);
        break;
      default:
        this._emit('message', msg);
    }
  }

  // --- high-level commands --------------------------------------------------

  /** Asks the host to scan the default VST3 location (or a given path). */
  scan(path) {
    return this._send(path ? { type: 'scan', path } : { type: 'scan' });
  }

  /**
   * Loads a plug-in by absolute path.
   * @param {string} path absolute path to the .vst3 bundle/file
   * @returns {boolean} true if the request was sent
   */
  load(path) {
    return this._send({ type: 'load', path });
  }

  /** Closes the loaded plug-in instance. */
  closePlugin(id) {
    return this._send({ type: 'close', id });
  }

  /**
   * Sends a MIDI note event to the loaded instrument.
   * @param {number} note MIDI note 0..127
   * @param {boolean} gate true = note on, false = note off
   * @param {number} [velocity] 0..1 (default 0.8)
   * @param {number} [channel] 0..15 (default 0)
   */
  note(note, gate, velocity = 0.8, channel = 0) {
    if (!this.loaded) return false;
    return this._send({
      type: 'note',
      id: this.loaded.id,
      channel,
      note,
      velocity,
      gate,
    });
  }

  /** Sets a plug-in parameter (normalized 0..1). */
  setParam(index, value) {
    if (!this.loaded) return false;
    return this._send({ type: 'param', id: this.loaded.id, index, value });
  }

  /** Opens or closes the plug-in's native editor window. */
  setEditor(open) {
    if (!this.loaded) return false;
    return this._send({ type: 'editor', id: this.loaded.id, action: open ? 'open' : 'close' });
  }
}

export default Vst3Bridge;