# PrintPiano — AR Paper Piano

Turn a **printed** piano keyboard into an instrument with augmented reality. Point a top-down camera at a paper keyboard (or load a sample video), calibrate the four corners once, and play: the app overlays the virtual keyboard on the paper, tracks your fingertips with MediaPipe, highlights the keys you touch and plays the notes with Web Audio.

<p align="center">
  <img src="assets/preview.gif" alt="PrintPiano preview: hands playing a printed paper keyboard with AR detection overlay" width="720">
</p>

## Features

- **Paper keyboard AR** — homography warps the virtual keyboard onto the printed one, perspective-correct.
- **4-click calibration** — click the four corners of the printed keyboard; no measurement needed.
- **Fingertip detection** — MediaPipe Hands tracks both hands; colored fingertip dots mark the keys you touch.
- **Sound** — each touched key triggers a note (triangle + square Web Audio synth, no samples to load).
- **Camera or video file** — use your webcam, pick a local video, or load the bundled sample (`assets/hands_demo.mp4`).
- **Debug overlay** — optional hand-skeleton view to see exactly what the detector sees.
- **English / Portuguese** UI (default EN, switchable in the toolbar).

## Quick start

No build step — plain ES modules. Serve the folder with any static server:

```bash
python tools/serve.py --port 8000
```

Then open `http://localhost:8000`.

1. **Source** — pick *Camera* (webcam) or *Video file* → *Load sample video*.
2. **Start** — the camera/video starts and the status shows *Running*.
3. **Calibrate** — click the four corners of the printed keyboard on the canvas (top-left → top-right → bottom-right → bottom-left, in that order).
4. **Play** — touch the paper keys; the pressed keys light up and the current notes appear below.

## Using a custom video

Pick **Video file** and choose any clip where the printed keyboard is visible. For reliable calibration the keyboard should stay still and unobstructed in the camera view. A static clip works best — the sample video has a fixed camera and a stationary paper keyboard.

## Print the keyboard

The printable keyboard is `assets/piano.png` (A4-friendly, landscape). Print it at 100% scale on a flat surface — the calibration step handles any perspective distortion, so paper curl or slight tilt is fine.

## How it works

- `src/homography.js` — computes the homography from the 4 clicked corners to the virtual keyboard layout.
- `src/detection.js` — maps MediaPipe hand landmarks to canvas coordinates (`toScreen`) and exposes the 5 fingertip landmarks.
- `src/piano_map.js` — builds the virtual key layout from the printed-keyboard geometry (white/black keys, octave range).
- `src/main.js` — orchestration: camera/video source, calibration flow, per-frame detection, key highlighting and audio.
- `tools/serve.py` — stdlib static server for local development.

The vendor bundle (MediaPipe vision tasks, WASM runtime, hand-landmarker model) lives in `vendor/` and is loaded as-is.

## Tech

Vanilla JS (ES modules, no build), MediaPipe Hands (Apache-2.0), Web Audio API. No external network calls at runtime — everything is served locally.

## License

MIT — see [LICENSE](LICENSE).