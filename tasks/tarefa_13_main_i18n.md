# Task: Translate src/main.js to English + integrate i18n

Read the existing `src/main.js` (content embedded below). Two changes:

1. Translate EVERYTHING to English: all comments, status messages, console
   messages, identifiers if any are Portuguese.
2. Integrate the i18n layer (new module `src/i18n.js`, exports
   `initI18n`, `t`, `getLang`, `setLang`, `applyToDom`, `SUPPORTED`):
   - import: `import { initI18n, t, setLang, applyToDom } from './i18n.js';`
   - at module start (after DOM refs), call `initI18n()` then `applyToDom()`.
   - replace hardcoded status strings with `t(...)`:
     - initial status: `t('statusClickStart')`
     - 'iniciando...' -> `t('statusStarting')`
     - 'pronto' -> `t('statusReady')`
     - 'aguardando...' -> `t('statusWaiting')`
     - '1 mão detectada' -> `t('statusOneHand')`
     - `${hands.length} mãos detectadas` -> `t('statusManyHands', { n: hands.length })`
     - 'Câmera desligada' -> `t('statusCameraOff')`
     - error message: `t('statusError', { message: ... })`
     - now-playing placeholder '—' -> `t('nowPlayingNone')`
   - wire the language selector:
     ```js
     const langSelect = document.getElementById('lang-select');
     if (langSelect) {
       langSelect.value = getLang(); // import getLang too
       langSelect.addEventListener('change', () => {
         setLang(langSelect.value);
         applyToDom();
         // refresh dynamic status text with the new language
         setStatus(running ? t('statusReady') : t('statusClickStart'));
       });
     }
     ```
     (import `getLang` as well). Keep `setStatus`/`setNowPlaying` helpers.
   - Also listen for `window.addEventListener('languagechange', ...)` only if
     needed; the selector handler above is enough — do NOT add a second
     listener that double-applies.

DO NOT change the detection/render/notes logic. Keep behavior identical
otherwise.

## Current content of src/main.js
<<<FILE src/main.js>>>

Respond ONLY with the file:

```src/main.js
...
```