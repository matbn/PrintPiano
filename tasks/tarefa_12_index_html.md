# Task: Translate index.html to English + add PT/EN language switcher

Read the existing `index.html` (content embedded below). Two changes:

1. Translate all user-visible text to English (it will be replaced at runtime
   by the i18n layer, but the static HTML must be English by default):
   - `<h1>PrintPiano — Piano XR</h1>` stays.
   - tagline -> "Point your fingers at the keyboard; the index finger plays the key."
   - buttons -> "Start camera" / "Stop"
   - sensitivity label -> "Sensitivity"
   - status -> "Click Start"
   - now-playing -> "—"
   - footer -> "MediaPipe (Apache-2.0) · Web Audio synthesis"
2. Add `data-i18n` attributes to every translatable element so the i18n layer
   can swap text at runtime, using these keys:
   - tagline p: `data-i18n="tagline"`
   - start button: `data-i18n="startCamera"`
   - stop button: `data-i18n="stop"`
   - sensitivity label text: `data-i18n="sensitivity"` (wrap the word in a span
     with the attribute so the input stays inside the label)
   - status span: `data-i18n="statusClickStart"`
   - now-playing span: `data-i18n="nowPlayingNone"`
   - footer p: `data-i18n="footerCredit"`
   - canvas: `data-i18n-attr="aria-label:canvasLabel"`
   - h1: leave as-is (same in both languages).
3. Add a language switcher inside the controls section, BEFORE the buttons:
   ```html
   <label class="lang-label" for="lang-select">
     <span data-i18n="languageLabel">Language</span>
     <select id="lang-select">
       <option value="en" selected>English</option>
       <option value="pt">Português</option>
     </select>
   </label>
   ```
4. Keep everything else (structure, ids, script tag) unchanged. Add
   `<html lang="en">`.

## Current content of index.html
<<<FILE index.html>>>

Respond ONLY with the file:

```index.html
...
```