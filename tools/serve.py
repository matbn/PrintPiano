#!/usr/bin/env python3
"""Local static server (stdlib only) for the project.

Usage:
    python tools/serve.py [--port 8000] [--host 0.0.0.0] [--dir .]

- Serves files from the project root directory (parent of tools/ by default).
- GET / returns index.html.
- Cache-Control: no-store on every response.
- 404 with a simple message when the file does not exist.
"""

import argparse
import functools
import http.server
import os
import socket
import socketserver
import sys

DEFAULT_PORT = 8000
DEFAULT_HOST = "0.0.0.0"

CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".wasm": "application/wasm",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".json": "application/json; charset=utf-8",
    ".task": "application/octet-stream",
}


class StaticHandler(http.server.SimpleHTTPRequestHandler):
    """Static handler with correct MIME types and no-store."""

    extensions_map = dict(http.server.SimpleHTTPRequestHandler.extensions_map)
    extensions_map.update(CONTENT_TYPES)
    extensions_map[""] = "application/octet-stream"

    def do_GET(self):
        # GET / -> index.html
        clean = self.path.split("?", 1)[0].split("#", 1)[0]
        if clean in ("", "/"):
            self.path = "/index.html"
        super().do_GET()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_error(self, code, message=None, explain=None):
        if code == 404:
            try:
                body = b"404 - file not found\n"
                self.send_response(404)
                self.send_header("Content-Type", "text/plain; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            except Exception:
                pass
        super().send_error(code, message, explain)

    def log_message(self, fmt, *args):
        sys.stdout.write("%s - %s\n" % (self.address_string(), fmt % args))
        sys.stdout.flush()


class ThreadingServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def project_root():
    return os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def lan_url(port):
    """Best-effort attempt to discover a reachable network IP."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
    except Exception:
        ip = None
    finally:
        s.close()
    if ip:
        return "http://%s:%d/" % (ip, port)
    return None


def main(argv=None):
    parser = argparse.ArgumentParser(description="Local static server.")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT,
                        help="port (default: %d)" % DEFAULT_PORT)
    parser.add_argument("--host", default=DEFAULT_HOST,
                        help="bind host (default: %s)" % DEFAULT_HOST)
    parser.add_argument("--dir", dest="directory", default=None,
                        help="root directory to serve (default: project root)")
    args = parser.parse_args(argv)

    root = os.path.abspath(args.directory or project_root())
    if not os.path.isdir(root):
        print("ERROR: directory does not exist: %s" % root, file=sys.stderr)
        return 2

    handler = functools.partial(StaticHandler, directory=root)

    try:
        httpd = ThreadingServer((args.host, args.port), handler)
    except OSError as exc:
        print("ERROR: could not bind to %s:%d (%s)"
              % (args.host, args.port, exc), file=sys.stderr)
        return 1

    with httpd:
        print("Serving: %s" % root)
        print("Visit:   http://localhost:%d/" % args.port)
        if args.host in ("0.0.0.0", "::"):
            net = lan_url(args.port)
            if net:
                print("Network: %s" % net)
        print("Press Ctrl+C to stop.")
        sys.stdout.flush()
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nStopped.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
