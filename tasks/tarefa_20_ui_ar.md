# Task 20: update index.html, css/style.css and src/i18n.js for the AR paper-piano flow

Context: src/main.js was rewritten for the AR flow (top-down camera of a printed piano on paper; the user calibrates 4 corners, then plays by touching the paper; the screen shows the camera feed with a warped virtual keyboard overlay). main.js uses these DOM ids: `#cam` (hidden video), `#scene` (canvas), `#btn-start`, `#btn-stop`, `#btn-calibrate` (NEW), `#sens` (range slider), `#status`, `#now-playing`, `#lang-select`. It renders status text through the i18n layer `t(key)` with keys: `statusNeedCalibration`, `statusCalibrating`, `statusPlaying`, `statusCameraOff`, `statusStarting`, `statusError` (with `{message}`), `nowPlayingNone`, plus the i18n module keys for the page chrome.

Update three files so the UI matches. English code/comments. Keep the visual style of css/style.css (dark theme) but adapt it.

## 1) index.html

- Keep the same overall layout (title, toolbar, canvas area, footer) but:
  - Toolbar buttons: Start (`#btn-start`), Stop (`#btn-stop`, disabled until running), Calibrate (`#btn-calibrate`, disabled until camera running), sensitivity slider `#sens` with a label, language select `#lang-select` with English/Português options (value en/pt).
  - `#status` paragraph and `#now-playing` paragraph.
  - A short hint line explaining the setup: place the printed keyboard under the camera, click Calibrate, then click the 4 corners of the printed keyboard, then play by touching the paper. Use data-i18n for it (key `hintSetup`).
  - Footer credit line (MediaPipe Apache-2.0 · Web Audio).
- Every user-facing text uses `data-i18n="key"` attributes (or `data-i18n-attr` for attributes like button titles). The i18n module applies translations on load and on language change.
- Load `src/main.js` as a module. Canvas `#scene` must be able to fill the available width and a reasonable height (e.g. 16:9 or fixed 540px height via CSS).

## 2) css/style.css

- Adapt the existing dark theme: toolbar with flex layout, buttons styled consistently (start=accent, stop=neutral, calibrate=secondary), canvas block centered with rounded border, status/now-playing readable, hint line muted and smaller.
- `#scene` should display block, width 100%, height auto with max-height around 70vh, cursor: crosshair while calibrating is nice-to-have (optional; main.js can toggle a class `calibrating` on the canvas — if you add that, style `.calibrating { cursor: crosshair; }`).

## 3) src/i18n.js

- Sync STRINGS with what the UI needs. Keep `SUPPORTED = ['en', 'pt']`, `DEFAULT_LANG = 'en'`, and all existing helper functions EXACTLY as they are (t, getLang, setLang, initI18n, applyToDom, languagechange event, localStorage persistence).
- Replace/adjust the STRINGS entries:
  - Keep: appTitle, btnStart, btnStop, sensLabel, footerCredit, nowPlayingNone, statusStarting, statusCameraOff, statusError, statusWaiting (you may drop statusWaiting if unused), langLabel if present.
  - Add (en / pt):
    - btnCalibrate: "Calibrate" / "Calibrar"
    - hintSetup: "Place the printed keyboard under the camera, click Calibrate, click the 4 corners of the printed keyboard (top-left, top-right, bottom-right, bottom-left), then play by touching the paper keys." / "Coloque o teclado impresso sob a câmera, clique em Calibrar, clique nos 4 cantos do teclado impresso (superior esquerdo, superior direito, inferior direito, inferior esquerdo) e toque nas teclas do papel para tocar."
    - statusNeedCalibration: "Camera running. Click Calibrate to start." / "Câmera ativa. Clique em Calibrar para começar."
    - statusCalibrating: "Click the 4 corners of the printed keyboard: top-left, top-right, bottom-right, bottom-left." / "Clique nos 4 cantos do teclado impresso: superior esquerdo, superior direito, inferior direito, inferior esquerdo."
    - statusPlaying: "Playing — touch the paper keys with your fingers." / "Tocando — toque nas teclas do papel com os dedos."
  - Remove keys that no UI text uses (e.g. old statusOneHand/statusManyHands if nothing references them anymore).
- The option text "Português" in the select stays as-is.

Respond ONLY with the three files, each in a code block with header:

```index.html
...
```

```css/style.css
...
```

```src/i18n.js
...
```

Current files for reference:

<<<FILE index.html>>>

<<<FILE css/style.css>>>

<<<FILE src/i18n.js>>>

<<<FILE src/main.js>>>