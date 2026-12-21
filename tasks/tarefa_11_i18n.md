# Task: Create src/i18n.js (EN/PT strings, default EN)

Create a new file `src/i18n.js` (ESM, no dependencies, English comments only)
that provides a tiny internationalization layer for the app.

## Specification

Export:

1. `SUPPORTED = ['en', 'pt']` and `DEFAULT_LANG = 'en'`.
2. `STRINGS` — object with two keys `en` and `pt`. Each holds the same set of
   keys. Keys and values (English first, then Portuguese translation):
   - `appTitle`: "PrintPiano — Piano XR" / same in both.
   - `tagline`: "Point your fingers at the keyboard; the index finger plays the key." /
     "Aponte os dedos para o teclado; o indicador toca a tecla."
   - `startCamera`: "Start camera" / "Iniciar câmera"
   - `stop`: "Stop" / "Parar"
   - `sensitivity`: "Sensitivity" / "Sensibilidade"
   - `statusCameraOff`: "Camera off" / "Câmera desligada"
   - `statusClickStart`: "Click Start" / "Clique em Iniciar"
   - `statusStarting`: "Starting..." / "Iniciando..."
   - `statusReady`: "Ready" / "Pronto"
   - `statusWaiting`: "Waiting for hands..." / "Aguardando mãos..."
   - `statusOneHand`: "1 hand detected" / "1 mão detectada"
   - `statusManyHands`: "{n} hands detected" / "{n} mãos detectadas"
   - `statusError`: "Error: {message}" / "Erro: {message}"
   - `nowPlayingNone`: "—" / "—"
   - `footerCredit`: "MediaPipe (Apache-2.0) · Web Audio synthesis" /
     "MediaPipe (Apache-2.0) · síntese Web Audio"
   - `languageLabel`: "Language" / "Idioma"
   - `canvasLabel`: "Virtual piano area" / "Área do piano virtual"
3. `t(key, params)` — returns the string for the current language; replaces
   `{name}` placeholders with `params[name]` when given; falls back to the
   English string, then to the key itself if missing.
4. `getLang()` / `setLang(lang)` — current language; `setLang` persists to
   `localStorage` under key `printpiano.lang` (guard with try/catch since
   localStorage may throw), updates `document.documentElement.lang`, and
   dispatches a `window` CustomEvent named `languagechange` with
   `detail: { lang }`.
5. `initI18n()` — reads the persisted language (default `en` if absent or
   invalid), applies it (calls the same apply logic as setLang without
   dispatching), and returns the current language.
6. `applyToDom(root)` — finds all elements with a `data-i18n` attribute (under
   `root`, default `document`) and sets their textContent to `t(key)`; also
   handles `data-i18n-attr` elements: attribute format `attr:key` (e.g.
   `data-i18n-attr="aria-label:canvasLabel"`) sets that attribute to `t(key)`.

## Rules
- English comments only. No dependencies. Pure ESM.
- Keep it under ~120 lines.

Respond ONLY with the file:

```src/i18n.js
...
```