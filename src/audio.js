/**
 * Piano XR — simple synthesizer based on the Web Audio API.
 *
 * "Piano-ish" timbre: sum of a sine (fundamental) + a triangle one
 * octave above with lower gain, going through a gain with a short ADSR
 * envelope (fast attack, decay, sustain and smooth release).
 *
 * No external dependencies. ESM.
 */

// ADSR envelope parameters (seconds / ratio)
const ADSR = {
  attack: 0.005, // rise to the peak
  decay: 0.1, // drop from the peak to the sustain
  sustain: 0.6, // sustained level (fraction of the peak)
  release: 0.25, // drop to silence
};

// Maximum (peak) level of each note, before the master gain
const PEAK = 0.22;

// Relative gain of the oscillator one octave above (triangle)
const OCTAVE_GAIN = 0.3;

// Maximum number of simultaneous voices (polyphony)
const MAX_VOICES = 10;

export class PianoSynth {
  constructor() {
    /** @type {AudioContext|null} created lazily (on the first noteOn) */
    this.ctx = null;
    /** @type {GainNode|null} master gain connected to destination */
    this.master = null;
    /** Map midi -> { oscs, gains, gain } of the active voices */
    this.voices = new Map();
  }

  /**
   * Creates the AudioContext and the master gain on first need.
   * Done lazily to respect autoplay policies.
   */
  _ensureCtx() {
    if (this.ctx) return;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return; // environment without Web Audio: the synthesizer stays inert
    try {
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.8;
      this.master.connect(this.ctx.destination);
    } catch (err) {
      this.ctx = null;
      this.master = null;
    }
  }

  /** Converts input into a valid integer MIDI note. */
  _toMidi(midi) {
    const m = Math.round(Number(midi));
    return Number.isFinite(m) ? m : null;
  }

  /** Frequency in Hz from a MIDI note (A4 = 69 = 440 Hz). */
  _freq(midi) {
    return 440 * 2 ** ((midi - 69) / 12);
  }

  /**
   * Releases old voice(s) if the polyphony limit is reached.
   * The first key of the Map is the oldest voice (insertion order).
   */
  _stealIfFull() {
    while (this.voices.size >= MAX_VOICES) {
      const oldest = this.voices.keys().next().value;
      if (oldest === undefined) break;
      this.noteOff(oldest);
    }
  }

  /**
   * Turns a note on.
   * @param {number} midi MIDI note (0..127)
   */
  noteOn(midi) {
    const m = this._toMidi(midi);
    if (m === null) return;

    this._ensureCtx();
    // Guards: no context, closed context or note already sounding
    if (!this.ctx || this.ctx.state === 'closed') return;
    if (this.voices.has(m)) return; // already sounding: ignore (avoids re-triggering)

    this._stealIfFull();

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const freq = this._freq(m);

    // Envelope gain of the voice
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(PEAK, now + ADSR.attack);
    gain.gain.linearRampToValueAtTime(
      PEAK * ADSR.sustain,
      now + ADSR.attack + ADSR.decay
    );
    gain.connect(this.master);

    // Oscillator 1: sine at the fundamental
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);
    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(1, now);
    osc1.connect(g1);
    g1.connect(gain);

    // Oscillator 2: triangle one octave above, with lower gain
    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2, now);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(OCTAVE_GAIN, now);
    osc2.connect(g2);
    g2.connect(gain);

    osc1.start(now);
    osc2.start(now);

    // Cleanup of the nodes when the oscillator ends
    osc1.onended = () => {
      try {
        g1.disconnect();
        g2.disconnect();
        gain.disconnect();
      } catch (_) {
        /* nodes already disconnected */
      }
    };

    this.voices.set(m, { oscs: [osc1, osc2], gains: [g1, g2], gain });
  }

  /**
   * Applies the release of a note and schedules the oscillators to stop.
   * @param {number} midi
   */
  noteOff(midi) {
    const m = this._toMidi(midi);
    if (m === null) return;

    const voice = this.voices.get(m);
    if (!voice) return; // nothing to do
    this.voices.delete(m); // remove from the map immediately

    if (!this.ctx || this.ctx.state === 'closed') return;

    const now = this.ctx.currentTime;
    const end = now + ADSR.release;

    try {
      const param = voice.gain.gain;
      param.cancelScheduledValues(now);
      // Effective current value (fallback to avoid a ramp starting from zero)
      const current = Math.max(param.value, 0.0001);
      param.setValueAtTime(current, now);
      param.exponentialRampToValueAtTime(0.0001, end);
    } catch (_) {
      /* automation unavailable: proceed with the stop */
    }

    for (const osc of voice.oscs) {
      try {
        osc.stop(end + 0.02);
      } catch (_) {
        /* oscillator already stopped */
      }
    }
    voice.oscs.length = 0;
  }

  /** Turns off all active voices (hand switch, tracking loss, etc.). */
  allOff() {
    for (const midi of Array.from(this.voices.keys())) {
      this.noteOff(midi);
    }
    this.voices.clear();
  }

  /** @returns {boolean} true if the context exists and is active. */
  get on() {
    return (
      !!this.ctx &&
      this.ctx.state !== 'suspended' &&
      this.ctx.state !== 'closed'
    );
  }

  /**
   * Resumes the context (must be called inside a user gesture).
   * @returns {Promise<boolean>} true if the context is running.
   */
  async resume() {
    this._ensureCtx();
    if (!this.ctx) return false;
    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch (_) {
        /* the gesture may have been blocked */
      }
    }
    return this.ctx.state === 'running';
  }
}

export default PianoSynth;
