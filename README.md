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
- **VST3 plug-ins** — import your own VST3 instruments and effects; MIDI from the paper keyboard is routed to the loaded plug-in and its native editor window opens on the desktop.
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

## VST3 plug-ins (instruments & effects)

PrintPiano can load **VST3** plug-ins so the paper keyboard drives your own
instruments and effects instead of the built-in synth. A small native host
(`native/vst3host/`) loads the plug-in, routes MIDI notes from the browser to
it, renders the audio back through WASAPI, and opens the plug-in's **native
editor window** on your desktop.

### Building the native host

The host is a Windows-only C++ executable built with the Steinberg VST3 SDK
(MIT licence). You need:

- Visual Studio 2022 Build Tools (MSVC)
- CMake 3.22+
- The [VST3 SDK](https://github.com/steinbergmedia/vst3sdk) (clone it; the host
  build expects it at `.orch/vst3sdk/sdk` or you can adjust `CMakeLists.txt`)

```bash
# 1. Clone the SDK with its submodules (not committed — build dependency only)
git clone --recursive https://github.com/steinbergmedia/vst3sdk .orch/vst3sdk

# 2. Build the four SDK hosting libraries (Release, x64)
cmake -S .orch/vst3sdk/sdk -B .orch/sdkbuild/build -G "Visual Studio 17 2022" -A x64
cmake --build .orch/sdkbuild/build --config Release --target base pluginterfaces sdk sdk_common sdk_hosting

# 3. Configure + build the host (or run native\vst3host\build_host.bat)
cmake -S native/vst3host -B native/vst3host/build -G "Visual Studio 17 2022" -A x64 \
      -DVST3_SDK_PATH="$(pwd)/.orch/vst3sdk/sdk" \
      -DVST3_SDK_LIB_DIR="$(pwd)/.orch/sdkbuild/build/lib/Release"
cmake --build native/vst3host/build --config Release
```

The result is `native/vst3host/build/Release/printpiano-vst3-host.exe`.

### Running

1. Start the host: `printpiano-vst3-host.exe` (listens on `ws://127.0.0.1:8765`).
2. Start the web app: `python tools/serve.py --port 8000` and open it.
3. In the **VST3** panel, click **Connect**, then **Scan** to discover plug-ins
   in `C:\Program Files\Common Files\VST3`.
4. Pick a plug-in and click **Load**. MIDI notes from the paper keyboard are
   routed to it; its audio plays through your default output device.
5. Click **Editor** to open the plug-in's native window on the desktop.

### Verification

The host was tested on Windows 11 with two permissively licensed, license-clean plug-ins:

- **TestSine** — the from-scratch instrument in
  [`native/vst3host/testplugin/`](native/vst3host/testplugin/) (source +
  `build_testplugin.bat` + `LICENSE`), Apache-2.0 like the rest of the
  repository, with a plain Win32 editor;
- **again** — the official Steinberg VST3 SDK sample (`AGain`, MIT), a real
  VSTGUI 4 plug-in (`CViewContainer`, bitmaps, sliders, text edit, VU meter),
  built from the SDK sources. Its VSTGUI editor opens inside the host window:
  [`docs/vst3-again-editor.png`](docs/vst3-again-editor.png), proof data in
  [`docs/vst3-again-proof.json`](docs/vst3-again-proof.json).

What was verified:

- scan + load works (`PHU BARK FFT COMPRESSOR`, no editor; TestSine and again,
  with editors)
- clicking **Editor** opens a native top-level `PrintPianoVst3Editor` window on
  the desktop; the plug-in's child view renders inside it once the browser is
  connected, and the window stays open after the browser disconnects —
  screenshot: [`docs/vst3-editor-window.png`](docs/vst3-editor-window.png)
- the SDK `again` sample's VSTGUI editor renders inside the same window
  (`VSTGUI` child window, "VST3 AGain" UI) — screenshot:
  [`docs/vst3-again-editor.png`](docs/vst3-again-editor.png)
- a MIDI note-on produces audible output through WASAPI: loopback capture shows
  a 440 Hz tone (dominant peak 440.04 Hz, RMS 0.28, peak amplitude 0.40,
  about -8 dBFS) — evidence:
  [`docs/vst3-audio-proof.json`](docs/vst3-audio-proof.json)
- closing the editor via protocol, closing the loaded plug-in, or clicking the
  window's close button all destroy the editor window cleanly

The proof scripts are committed under
[`native/vst3host/tests/`](native/vst3host/tests/), so the editor and audio
proofs can be reproduced from the repository:

```bat
native\vst3host\build_host.bat
native\vst3host\testplugin\build_testplugin.bat

rem start the host in another terminal, then:
python native/vst3host/tests/editor_proof.py
python native/vst3host/tests/editor_lifecycle_test.py
python native/vst3host/tests/again_editor_proof.py
python native/vst3host/tests/wasapi_loopback_proof.py
```

`editor_proof.py` loads TestSine, opens its native editor, reads the child
`Edit` text (`PrintPiano TestSine: 0 note(s)`), screenshots the window to
`native/vst3host/tests/out/editor_screenshot.png` and checks the window
survives a WebSocket disconnect. `again_editor_proof.py` does the same for the
SDK `again` sample (checks the visible `VSTGUI` child window and a non-trivial
screenshot); how to build `again.vst3` is described in
[`native/vst3host/README.md`](native/vst3host/README.md).
`wasapi_loopback_proof.py` captures the render endpoint with WASAPI loopback
while a note is playing and checks the 440 Hz FFT peak; when the host's audio
is routed to another output device (Windows per-app output setting), set
`PRINTPIANO_LOOPBACK_DEVICE` to a substring of that device's name (for example
`NVIDIA` or `USB`). See
[`native/vst3host/README.md`](native/vst3host/README.md) for the full
protocol, prerequisites and expected output.

### User responsibility

> **The plug-ins you import are your own responsibility.** PrintPiano does not
> bundle, distribute, or endorse any third-party VST3 plug-in. You are solely
> responsible for obtaining, licensing, and complying with the terms of every
> plug-in you load. The only bundled plug-in source in this repository is the
> TestSine test instrument (part of this project, Apache-2.0, see
> `native/vst3host/testplugin/`); the VST3 SDK itself is MIT-licensed.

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

Apache License 2.0 — see [LICENSE](LICENSE).