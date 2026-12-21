# Task 0: static server + image copy

Create two items:

1. `tools/serve.py` — local static server in Python (stdlib only:
   `http.server`, `socketserver`, `functools`, `argparse`), no dependencies:
   - serves the files from the project root directory (default: the parent
     directory of `tools/`), default port 8000 (`--port` argument);
   - correct Content-Type for `.html`, `.css`, `.js`, `.mjs`, `.wasm`,
     `.png`, `.jpg`, `.json`, `.task` (use `application/octet-stream` for
     `.task`);
   - `Cache-Control: no-store` header (makes development easier);
   - when it receives GET `/`, serves `index.html`;
   - if the file doesn't exist, responds with 404 and a simple message.
   - Prints the URL accessed to stdout on startup.

2. Copy `piano.png` (project root) to `assets/piano.png`. Since binaries can't
   be copied via text, instead: create a script
   `tools/copy_assets.py` that copies `piano.png` to `assets/piano.png`
   (creating the folder) using `shutil.copy2`, and prints "OK" at the end.

Respond ONLY with the files, code blocks with header:

