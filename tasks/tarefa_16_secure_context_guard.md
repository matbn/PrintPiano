# Task 16: secure-context guard before getUserMedia

Context: navigator.mediaDevices is undefined when the page is served over a non-secure origin (not localhost, not HTTPS). Currently start() calls navigator.mediaDevices.getUserMedia directly and crashes with "Cannot read properties of undefined (reading 'getUserMedia')".

Requirement: inside the start flow, BEFORE calling getUserMedia, check if navigator.mediaDevices is available. If not, set the status element text (via the i18n layer t()) to a clear English message explaining the page must be opened via http://localhost or HTTPS to use the camera, and return without starting. Do not change any other behavior.

The i18n module is src/i18n.js exporting t(key, params). Add the new message keys to src/i18n.js (en: e.g. "Camera requires a secure context: open this page via http://localhost or HTTPS." ; pt: "A câmera exige um contexto seguro: abra esta página via http://localhost ou HTTPS.") following the existing key naming convention (statusXxx).

Here is the current src/main.js (relevant part) and src/i18n.js:

<<<FILE src/main.js>>>

<<<FILE src/i18n.js>>>

Respond ONLY with the corrected files, each in a code block with header:

```src/main.js
...
```

```src/i18n.js
...
```
