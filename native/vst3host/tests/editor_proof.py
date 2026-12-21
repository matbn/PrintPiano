"""Visual proof that the PrintPiano VST3 host opens a native editor window.

Connects over WebSocket, loads TestSine.vst3, requests the editor, then:
  - locates the PrintPianoVst3Editor HWND on the desktop
  - reads window title, visibility, rect, owning PID
  - enumerates child controls and reads the EDIT label text
  - captures a screenshot of the window region to
    native/vst3host/tests/out/editor_screenshot.png (override with PRINTPIANO_PROOF_OUT)
  - closes the WebSocket and confirms the window still exists afterwards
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

from PIL import ImageGrab

user32 = ctypes.windll.user32
kernel32 = ctypes.windll.kernel32

# Resolve paths relative to the repository so the script can be run from any
# working directory. Override the output directory with PRINTPIANO_PROOF_OUT.
REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
OUT_DIR = os.environ.get(
    "PRINTPIANO_PROOF_OUT",
    os.path.join(REPO_ROOT, "native", "vst3host", "tests", "out"),
)
os.makedirs(OUT_DIR, exist_ok=True)
TESTSINE_DEFAULT = os.path.expandvars(r"%LOCALAPPDATA%\Programs\Common\VST3\TestSine.vst3")

user32.FindWindowW.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR]
user32.FindWindowW.restype = wintypes.HWND
user32.IsWindowVisible.argtypes = [wintypes.HWND]
user32.IsWindowVisible.restype = wintypes.BOOL
user32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user32.GetWindowTextW.restype = ctypes.c_int
user32.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user32.GetClassNameW.restype = ctypes.c_int
user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
user32.GetWindowRect.restype = wintypes.BOOL
user32.GetClientRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
user32.GetClientRect.restype = wintypes.BOOL
user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user32.GetWindowThreadProcessId.restype = wintypes.DWORD
user32.SendMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user32.SendMessageW.restype = ctypes.c_ssize_t
user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int,
                                ctypes.c_int, ctypes.c_int, wintypes.UINT]
user32.SetWindowPos.restype = wintypes.BOOL
user32.EnumChildWindows.argtypes = [wintypes.HWND, ctypes.c_void_p, wintypes.LPARAM]
user32.EnumChildWindows.restype = wintypes.BOOL

WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
WM_GETTEXT = 0x000D
WM_GETTEXTLENGTH = 0x000E
HWND_TOPMOST = wintypes.HWND(-1)
SWP_NOMOVE = 0x0002
SWP_NOSIZE = 0x0001
SWP_SHOWWINDOW = 0x0040


def window_text(hwnd):
    n = user32.GetWindowTextLengthW(hwnd) if hasattr(user32, "GetWindowTextLengthW") else 0
    buf = ctypes.create_unicode_buffer(1024)
    user32.GetWindowTextW(hwnd, buf, 1024)
    return buf.value


def class_name(hwnd):
    buf = ctypes.create_unicode_buffer(256)
    user32.GetClassNameW(hwnd, buf, 256)
    return buf.value


def control_text(hwnd):
    """Read text from a control in another process via WM_GETTEXT (marshalled)."""
    length = user32.SendMessageW(hwnd, WM_GETTEXTLENGTH, 0, 0)
    buf = ctypes.create_unicode_buffer(max(length + 2, 2))
    user32.SendMessageW(hwnd, WM_GETTEXT, len(buf), ctypes.addressof(buf))
    return buf.value


def child_controls(parent):
    out = []

    def cb(hwnd, _lparam):
        out.append({
            "hwnd": int(hwnd),
            "class": class_name(hwnd),
            "text": control_text(hwnd),
            "visible": bool(user32.IsWindowVisible(hwnd)),
        })
        return True

    user32.EnumChildWindows(parent, WNDENUMPROC(cb), 0)
    return out


# --------------------------------------------------------------------------
# Minimal RFC 6455 WebSocket client
# --------------------------------------------------------------------------
def ws_connect(host, port):
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.settimeout(5.0)
    s.connect((host, port))
    key = base64.b64encode(b'printpiano-test').decode()
    req = (
        f"GET / HTTP/1.1\r\nHost: {host}:{port}\r\nUpgrade: websocket\r\n"
        f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\n"
        f"Sec-WebSocket-Version: 13\r\n\r\n"
    )
    s.sendall(req.encode())
    resp = s.recv(4096)
    if b"101" not in resp:
        raise RuntimeError(f"handshake failed: {resp[:80]!r}")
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
    mask = b'\x00\x00\x00\x00'
    s.sendall(bytes(hdr) + mask + data)


def ws_recv(s, timeout=2.0):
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
        msg = ws_recv(s, max(0.1, deadline - time.time()))
        if msg and needle in msg:
            return msg
    return None


def main():
    # Make this process DPI-aware so GetWindowRect and ImageGrab agree on
    # physical pixels (otherwise Windows virtualises coordinates and the
    # grab may be offset on scaled displays).
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(2)
    except Exception:
        user32.SetProcessDPIAware()

    report = {}
    s = ws_connect("127.0.0.1", 8765)
    ws_send(s, {"type": "hello", "name": "proof", "protocolVersion": "1"})
    hello = wait_for(s, '"type":"hello"')
    report["hello"] = hello
    print("hello:", hello)

    testin_path = os.environ.get("TESTSINE_VST3") or TESTSINE_DEFAULT
    ws_send(s, {"type": "load", "path": testin_path})
    loaded = wait_for(s, '"type":"loaded"')
    report["loaded"] = loaded
    print("loaded:", loaded)
    if not loaded:
        print("FAIL: could not load TestSine")
        return 1
    plugin_id = json.loads(loaded)["id"]

    ws_send(s, {"type": "editor", "id": plugin_id, "action": "open"})
    editor_reply = wait_for(s, '"type":"editor"')
    report["editor_reply"] = editor_reply
    print("editor reply:", editor_reply)

    time.sleep(1.5)

    hwnd = user32.FindWindowW("PrintPianoVst3Editor", None)
    report["hwnd"] = int(hwnd) if hwnd else None
    print("FindWindowW(PrintPianoVst3Editor):", hwnd)

    if not hwnd:
        print("FAIL: editor window not found while client connected")
        return 1

    rect = wintypes.RECT()
    user32.GetWindowRect(hwnd, ctypes.byref(rect))
    crect = wintypes.RECT()
    user32.GetClientRect(hwnd, ctypes.byref(crect))
    pid = wintypes.DWORD()
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))

    kids = child_controls(hwnd)
    info = {
        "hwnd": int(hwnd),
        "class": class_name(hwnd),
        "title": window_text(hwnd),
        "visible": bool(user32.IsWindowVisible(hwnd)),
        "rect": [rect.left, rect.top, rect.right, rect.bottom],
        "client_size": [crect.right - crect.left, crect.bottom - crect.top],
        "pid": int(pid.value),
        "children": kids,
    }
    report["window"] = info
    print("window info:", json.dumps(info, indent=2, ensure_ascii=False))

    # Bring the window to the top so the screen grab shows it unobstructed.
    user32.SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW)
    time.sleep(0.4)

    bbox = (rect.left, rect.top, rect.right, rect.bottom)
    img = ImageGrab.grab(bbox=bbox)
    out_png = os.path.join(OUT_DIR, "editor_screenshot.png")
    img.save(out_png)
    report["screenshot"] = out_png
    report["screenshot_size"] = list(img.size)
    # Simple sanity check: image should not be a single flat color.
    colors = img.convert("RGB").getcolors(maxcolors=100000)
    report["distinct_colors"] = len(colors) if colors else -1
    print(f"screenshot saved: {out_png} size={img.size} distinct_colors={report['distinct_colors']}")

    # Detach topmost again (plain restore not needed for the proof).
    s.close()
    report["socket_closed"] = True
    time.sleep(1.0)

    hwnd_after = user32.FindWindowW("PrintPianoVst3Editor", None)
    report["hwnd_after_disconnect"] = int(hwnd_after) if hwnd_after else None
    print("hwnd after disconnect:", hwnd_after)
    if hwnd_after:
        report["text_after_disconnect"] = [c["text"] for c in child_controls(hwnd_after)]

    out_txt = os.path.join(OUT_DIR, "editor_proof.json")
    with open(out_txt, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, ensure_ascii=False)
    print("report saved:", out_txt)

    ok = (
        info["visible"]
        and any("PrintPiano TestSine" in c["text"] for c in kids)
        and bool(hwnd_after)
    )
    print("RESULT:", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
