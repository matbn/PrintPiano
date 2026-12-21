# PrintPiano VST3 host

Native Windows helper that lets the PrintPiano web app load VST3 plug-ins
(instruments and effects). The browser cannot load `.vst3` binaries itself, so
this small C++ executable:

- exposes a WebSocket server on `ws://127.0.0.1:8765` (the browser connects to
  it via `src/vst3_bridge.js`);
- scans VST3 plug-in folders, loads a plug-in and renders its audio through
  WASAPI to the default output device;
- routes MIDI note on/off messages from the paper keyboard to the loaded
  plug-in;
- opens the plug-in's **native editor window** on the desktop (`PrintPianoVst3Editor`
  top-level Win32 window) and keeps it alive until closed.

## Files

- `src/main.cpp` — WebSocket server, JSON protocol, main-thread dispatch window.
- `src/ws_server.cpp` — minimal WinSock2 RFC 6455 WebSocket server.
- `src/plugin_host.cpp`, `include/plugin_host.h` — VST3 hosting (scan, load,
  MIDI events, parameters, native editor window, WASAPI render loop).
- `CMakeLists.txt` — builds `printpiano-vst3-host.exe`.
- `build_host.bat` — wrapper that locates vcvars64 + CMake and builds the host.
- `testplugin/` — from-scratch VST3 test instrument (`TestSine`), Apache-2.0
  like the rest of the project, with a plain Win32 editor; used by the runtime
  tests (see `testplugin/LICENSE`).
- `tests/` — Python runtime proof scripts (editor window, WASAPI loopback
  audio, editor lifecycle, WebSocket smoke test).

## Building the host

Prerequisites: Visual Studio 2022 Build Tools (MSVC x64), CMake 3.22+, the
Steinberg VST3 SDK (MIT licence) cloned with submodules at `.orch/vst3sdk`, and
its hosting libraries built in `.orch/sdkbuild/build2/lib/Release`.

```bash
git clone --recursive https://github.com/steinbergmedia/vst3sdk .orch/vst3sdk
cmake -S .orch/vst3sdk/sdk -B .orch/sdkbuild/build2 -G "Visual Studio 17 2022" -A x64
cmake --build .orch/sdkbuild/build2 --config Release \
      --target base pluginterfaces sdk sdk_common sdk_hosting

# Build the host (defaults match the paths above; override via arguments):
native\vst3host\build_host.bat
```

Or manually:

```bash
cmake -S native/vst3host -B native/vst3host/build -G "Visual Studio 17 2022" -A x64 \
      -DVST3_SDK_PATH="$(pwd)/.orch/vst3sdk/sdk" \
      -DVST3_SDK_LIB_DIR="$(pwd)/.orch/sdkbuild/build2/lib/Release"
cmake --build native/vst3host/build --config Release
```

Result: `native/vst3host/build/Release/printpiano-vst3-host.exe`.

## Building the TestSine test plug-in (Apache-2.0)

`testplugin/` is a minimal VST3 instrument written from scratch for this
repository (not a Steinberg SDK sample). It renders a sine wave per active note
and shows a small Win32 editor window with the text
`PrintPiano TestSine: N note(s)`. It is released under the project's Apache-2.0 license (`testplugin/LICENSE`).

```bat
native\vst3host\testplugin\build_testplugin.bat
```

The script builds `TestSine.vst3` and copies it to
`%LOCALAPPDATA%\Programs\Common\VST3\TestSine.vst3`, where the host's default
scan (and the test scripts) find it. It accepts optional `[SDK_PATH]` and
`[SDK_LIB_DIR]` arguments, defaulting to `.orch\vst3sdk\sdk` and
`.orch\sdkbuild\build2\lib\Release`.

## Testing with the SDK `again` sample (MIT)

The official Steinberg VST3 SDK ships an MIT-licensed sample effect called
`again` (AGain) that uses a real **VSTGUI 4** editor: a `CViewContainer` with
bitmaps, a text edit, a button, a slider and a VU meter described by
`again.uidesc`. Building and opening it exercises the full VSTGUI path in the
host, in addition to the plain Win32 view of TestSine.

Build it from the SDK clone used for the host libraries (`.orch/vst3sdk`, build
tree `.orch/sdkbuild/build2`):

```bat
cmake --build .orch\sdkbuild\build2 --config Release ^
      --target vstgui vstgui_support vstgui_uidescription
cmake --build .orch\sdkbuild\build2 --config Release --target again

rem copy the bundle into the per-user VST3 folder (the sample's post-build
rem step tries to create a symlink under ProgramData and may fail without
rem administrator rights):
xcopy /E /I /Y .orch\sdkbuild\build2\VST3\Release\again.vst3 ^
      %LOCALAPPDATA%\Programs\Common\VST3\again.vst3
```

With the host running, prove the VSTGUI editor opens inside the host window:

```bash
python native/vst3host/tests/again_editor_proof.py
```

The script loads `again.vst3`, requests its editor, finds the top-level
`PrintPianoVst3Editor` HWND, verifies a visible `VSTGUI...` child window and a
non-flat screenshot, then checks the window survives a WebSocket disconnect.
Override the bundle path with the `AGAIN_VST3` env var. Committed evidence:
[`docs/vst3-again-editor.png`](../../docs/vst3-again-editor.png) and
[`docs/vst3-again-proof.json`](../../docs/vst3-again-proof.json).

Note: on a memory-constrained machine the Visual Studio 2022 Build Tools
compiler can crash while building VSTGUI (cl.exe error D8040) when many
projects build in parallel. Building `vstgui.vcxproj` on its own (MSBuild with
`/p:BuildProjectReferences=false /m:1`) works around it.

## Running

```
native\vst3host\build\Release\printpiano-vst3-host.exe
```

The host listens on `ws://127.0.0.1:8765` and logs to stdout. Start the web app
(`python tools/serve.py --port 8000`), open it and use the VST3 panel: Connect →
Scan → Load → Editor.

Protocol messages (JSON over WebSocket):

| type | fields | reply |
| --- | --- | --- |
| `hello` | `name`, `protocolVersion` | `{"type":"hello",...}` |
| `scan` | `path` (optional; empty = default VST3 folders) | `{"type":"scan","plugins":[...]}` |
| `load` | `path` | `{"type":"loaded","id":N,"name":...,"hasEditor":bool,"sampleRate":...,"blockSize":...}` |
| `note` | `id`, `channel`, `note`, `velocity`, `gate` | — |
| `param` | `id`, `paramId`, `value` (normalized 0..1) | — |
| `editor` | `id`, `action`: `open`/`close` | `{"type":"editor","id":N,"state":"open"|"closed"}` |
| `close` | `id` | `{"type":"closed","id":N}` |

## Runtime tests

All test scripts are plain Python 3 (standard library plus `Pillow` for
`editor_proof.py` and `numpy` for `wasapi_loopback_proof.py`) and can be run
from any directory. Outputs go to `native/vst3host/tests/out/` by default
(override with the `PRINTPIANO_PROOF_OUT` env var).

Start the host first, then run:

```bash
python native/vst3host/tests/editor_proof.py
# Loads TestSine.vst3, sends {"type":"editor","action":"open"}, locates the
# top-level HWND class "PrintPianoVst3Editor", reads the child Edit control
# text ("PrintPiano TestSine: 0 note(s)"), takes a screenshot to
# tests/out/editor_screenshot.png, closes the socket and checks the window
# is still open. Exit code 0 + "RESULT: PASS" on success.

python native/vst3host/tests/wasapi_loopback_proof.py
# Captures the default render endpoint with WASAPI loopback, sends MIDI note
# 69 (A4) to TestSine, verifies the dominant FFT peak is 440 Hz and saves
# tests/out/audio_capture.wav + tests/out/audio_proof.json. "RESULT: PASS".
# If the host's audio is routed to another output device (Windows per-app
# output setting), set PRINTPIANO_LOOPBACK_DEVICE to a substring of that
# device's friendly name, e.g. PRINTPIANO_LOOPBACK_DEVICE=NVIDIA or =USB.

python native/vst3host/tests/again_editor_proof.py
# Same idea for the SDK 'again' sample (MIT, VSTGUI editor): verifies the
# visible VSTGUI child window and saves tests/out/again_editor_screenshot.png.
# Requires again.vst3 (see "Testing with the SDK again sample" above).

python native/vst3host/tests/editor_lifecycle_test.py
# Fresh host required (no other editor window open). Covers: [1] editor close
# via protocol destroys the HWND; [2] closing the plug-in with its editor open
# destroys the HWND; [3] WM_CLOSE (the X button) detaches and replies closed;
# [3b] the editor can be reopened afterwards. "RESULT: PASS".

python native/vst3host/tests/vst3_test_client.py
# Simple WebSocket smoke test: hello, scan, load first plug-in, send a note.
```

The committed evidence from the last run is in
[`docs/vst3-editor-window.png`](../../docs/vst3-editor-window.png),
[`docs/vst3-editor-proof.json`](../../docs/vst3-editor-proof.json),
[`docs/vst3-again-editor.png`](../../docs/vst3-again-editor.png),
[`docs/vst3-again-proof.json`](../../docs/vst3-again-proof.json) and
[`docs/vst3-audio-proof.json`](../../docs/vst3-audio-proof.json).

## Licence notes

- PrintPiano, including the native host and `testplugin/` (TestSine), is
  released under the Apache License 2.0 — see the repository `LICENSE` file
  (and `testplugin/LICENSE`, a copy of it).
- The host links against the Steinberg VST3 SDK (MIT) and, when built with the
  SDK samples, VSTGUI (MIT). No copyleft code is used.
- The `again` sample used for the VSTGUI editor proof is part of the Steinberg
  VST3 SDK and is MIT-licensed; it is built from the SDK sources and is not
  committed to this repository.
- Plug-ins that users import are **their own responsibility**: PrintPiano does
  not bundle, distribute or endorse third-party VST3 plug-ins. The only
  bundled plug-in source is the TestSine test instrument, part of this
  repository (Apache-2.0).
