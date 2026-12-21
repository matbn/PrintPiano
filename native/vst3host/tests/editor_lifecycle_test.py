"""Lifecycle test for native VST3 editor windows.

Verifies:
  1. editor close (protocol) detaches and destroys the HWND
  2. closing a plug-in while its editor is open destroys the HWND
  3. the user clicking the X button (WM_CLOSE) detaches the view cleanly
"""
import base64
import ctypes
import json
import os
import socket
import struct
import sys
import time
from ctypes import wintypes

user32 = ctypes.windll.user32

TESTSINE_DEFAULT = os.path.expandvars(r"%LOCALAPPDATA%\Programs\Common\VST3\TestSine.vst3")
user32.FindWindowW.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR]
user32.FindWindowW.restype = wintypes.HWND
user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user32.PostMessageW.restype = wintypes.BOOL
WM_CLOSE = 0x0010
EDITOR_CLASS = "PrintPianoVst3Editor"


def ws_connect(host, port):
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.settimeout(5.0)
    s.connect((host, port))
    key = base64.b64encode(b'printpiano-lifecycle').decode()
    req = (f"GET / HTTP/1.1\r\nHost: {host}:{port}\r\nUpgrade: websocket\r\n"
           f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\n"
           f"Sec-WebSocket-Version: 13\r\n\r\n")
    s.sendall(req.encode())
    if b"101" not in s.recv(4096):
        raise RuntimeError("handshake failed")
    return s


def ws_send(s, obj):
    data = json.dumps(obj).encode()
    hdr = bytearray([0x81])
    ln = len(data)
    if ln < 126:
        hdr.append(0x80 | ln)
    elif ln < 65536:
        hdr += bytes([0x80 | 126, ln >> 8, ln & 0xFF])
    else:
        hdr += bytes([0x80 | 127]) + struct.pack(">Q", ln)
    s.sendall(bytes(hdr) + b'\x00\x00\x00\x00' + data)


def ws_recv(s, timeout=1.0):
    s.settimeout(timeout)
    try:
        hdr = s.recv(2)
        if len(hdr) < 2:
            return None
        opcode = hdr[0] & 0x0F
        ln = hdr[1] & 0x7F
        if ln == 126:
            ln = struct.unpack(">H", s.recv(2))[0]
        elif ln == 127:
            ln = struct.unpack(">Q", s.recv(8))[0]
        data = b""
        while len(data) < ln:
            chunk = s.recv(ln - len(data))
            if not chunk:
                break
            data += chunk
        if opcode == 0x1:
            return data.decode("utf-8", "replace")
    except Exception:
        return None
    return None


def wait_for(s, needle, timeout=4.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        msg = ws_recv(s, max(0.05, deadline - time.time()))
        if msg and needle in msg:
            return msg
    return None


def editor_hwnd():
    return int(user32.FindWindowW(EDITOR_CLASS, None) or 0)


def main():
    ok = True
    s = ws_connect("127.0.0.1", 8765)
    ws_send(s, {"type": "hello", "name": "lifecycle", "protocolVersion": "1"})
    wait_for(s, '"type":"hello"')

    testin_path = os.environ.get("TESTSINE_VST3") or TESTSINE_DEFAULT

    # --- 1. editor close via protocol
    ws_send(s, {"type": "load", "path": testin_path})
    loaded = wait_for(s, '"type":"loaded"')
    pid = json.loads(loaded)["id"]
    ws_send(s, {"type": "editor", "id": pid, "action": "open"})
    r = wait_for(s, '"type":"editor"')
    h1 = editor_hwnd()
    print(f"[1] open -> reply={r} hwnd={h1}")
    ws_send(s, {"type": "editor", "id": pid, "action": "close"})
    r2 = wait_for(s, '"state":"closed"')
    time.sleep(0.4)
    h2 = editor_hwnd()
    print(f"[1] close -> reply={r2} hwnd_after={h2}")
    ok = ok and bool(h1) and r2 is not None and h2 == 0

    # --- 2. close plug-in while editor open
    ws_send(s, {"type": "close", "id": pid})
    wait_for(s, '"type":"closed"')
    ws_send(s, {"type": "load", "path": testin_path})
    loaded = wait_for(s, '"type":"loaded"')
    pid = json.loads(loaded)["id"]
    ws_send(s, {"type": "editor", "id": pid, "action": "open"})
    wait_for(s, '"type":"editor"')
    h3 = editor_hwnd()
    print(f"[2] open -> hwnd={h3}")
    ws_send(s, {"type": "close", "id": pid})
    r4 = wait_for(s, '"type":"closed"')
    time.sleep(0.4)
    h4 = editor_hwnd()
    print(f"[2] plugin close -> reply={r4} hwnd_after={h4}")
    ok = ok and bool(h3) and r4 is not None and h4 == 0

    # --- 3. user clicks the X button (WM_CLOSE)
    ws_send(s, {"type": "load", "path": testin_path})
    loaded = wait_for(s, '"type":"loaded"')
    pid = json.loads(loaded)["id"]
    ws_send(s, {"type": "editor", "id": pid, "action": "open"})
    wait_for(s, '"type":"editor"')
    h5 = editor_hwnd()
    print(f"[3] open -> hwnd={h5}")
    if h5:
        user32.PostMessageW(h5, WM_CLOSE, 0, 0)
    r5 = wait_for(s, '"state":"closed"')
    time.sleep(0.5)
    h6 = editor_hwnd()
    print(f"[3] WM_CLOSE -> reply={r5} hwnd_after={h6}")
    ok = ok and bool(h5) and r5 is not None and h6 == 0

    # Re-open after WM_CLOSE to prove the instance is still usable.
    ws_send(s, {"type": "editor", "id": pid, "action": "open"})
    r6 = wait_for(s, '"type":"editor"')
    h7 = editor_hwnd()
    print(f"[3b] reopen -> reply={r6} hwnd={h7}")
    ok = ok and bool(h7) and r6 is not None and '"open"' in r6
    ws_send(s, {"type": "editor", "id": pid, "action": "close"})
    wait_for(s, '"state":"closed"')
    ws_send(s, {"type": "close", "id": pid})
    wait_for(s, '"type":"closed"')

    s.close()
    print("RESULT:", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
