# Task 5: index.html + css/style.css — page layout

Write `index.html` and `css/style.css` (no external dependencies, no CDN
fonts or icons) for the PrintPiano page.

## Layout (desktop, dark background)
- `<video id="cam">` hidden (`display:none`), `playsinline`, `autoplay`,
  `muted`.
- `<canvas id="scene">` visible, occupies the central area (e.g., 960x540 or
  responsive width up to 960px, proportional height). On the canvas the app
  draws: video (cover, mirrored), piano image, hand points.
- Overlay (pure HTML, positioned with CSS over the canvas, or inside the
  canvas via drawImage — choose HTML for simplicity):
  - `<img id="piano-img" src="../assets/piano.png">` NO — the image is drawn
    INSIDE the canvas by the app. Instead, create an optional element
    `<canvas id="overlay">`. Leave the piano drawing to main.js; the HTML only
    needs the main canvas.
- Controls panel (below the canvas):
  - `<button id="btn-start">Start camera</button>`
  - `<button id="btn-stop">Stop</button>`
  - `<label>Sensitivity <input id="sens" type="range" min="0" max="1" step="0.05" value="0.5"></label>`
  - `<span id="status">Camera off</span>`
  - `<span id="now-playing">—</span>` (current note)
- Title `<h1>PrintPiano — Piano XR</h1>` and a short instruction paragraph
  ("Point your fingers at the keyboard; the index finger plays the key").
- Footer: "MediaPipe (Apache-2.0) · Web Audio synthesis".

## CSS
- Dark theme (background #111, text #eee), canvas with rounded border and
  shadow; controls with simple, accessible buttons (visible focus).
- Responsive: canvas with `max-width: 100%`, flexible panel.

## HTML
- `<!DOCTYPE html>`, `<html lang="pt-BR">`, meta charset/viewport.
- `<script type="module" src="src/main.js"></script>` at the end of the body.
- Links: `<link rel="stylesheet" href="css/style.css">`.

## Rules
- No libraries/CDN; pure HTML/CSS.
- Comments in Portuguese.

Respond ONLY with the two files, code blocks with header:

