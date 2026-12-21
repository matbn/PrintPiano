"""Visual proof that the PrintPiano VST3 host opens the native VSTGUI editor of
the official Steinberg SDK 'again' sample (MIT licensed).

The 'again' sample is a real VSTGUI 4 plug-in (CViewContainer, bitmaps,
sliders, text edit, VU meter) built from the VST3 SDK. Load it over WebSocket,
request its editor, then:
  - locate the PrintPianoVst3Editor HWND on the desktop
  - verify the embedded VSTGUI child window is present and visible
  - capture a screenshot of the window region to
    native/vst3host/tests/out/again_editor_screenshot.png
    (override the output directory with PRINTPIANO_PROOF_OUT)
  - close the WebSocket and confirm the window still exists afterwards

Prerequisite: the 'again' sample must be built and installed, see
native/vst3host/README.md ("Testing with the SDK again sample").
Override the bundle path with the AGAIN_VST3 environment variable.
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

# Resolve paths relative to the repository so the script can be run from any
# working directory. Override the output directory with PRINTPIANO_PROOF_OUT.
REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
OUT_DIR = os.environ.get(
    "PRINTPIANO_PROOF_OUT",
    os.path.join(REPO_ROOT, "native", "vst3host", "tests", "out"),
)
os.makedirs(OUT_DIR, exist_ok=True)
AGAIN_DEFAULT = os.path.expandvars(r"%LOCALAPPDATA%\Programs\Common\VST3\again.vst3")

user32 = ctypes.windll.user32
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
    buf = ctypes.create_unicode_buffer(1024)
    user32.GetWindowTextW(hwnd, buf, 1024)
    return buf.value


def class_name(hwnd):
    buf = ctypes.create_unicode_buffer(256)
    user32.GetClassNameW(hwnd, buf, 256)
    return buf.value


def control_text(hwnd):
    length = user32.SendMessageW(hwnd, WM_GETTEXTLENGTH, 0, 0)
    if length <= 0 or length > 4096:
        return ""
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


def ws_connect(host, port):
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.settimeout(5.0)
    s.connect((host, port))
    key = base64.b64encode(b'printpiano-again').decode()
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


def wait_for(s, needle, timeout=5.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        msg = ws_recv(s, max(0.1, deadline - time.time()))
        if msg and needle in msg:
            return msg
        if msg and '"type":"error"' in msg:
            print("error reply:", msg)
    return None


def main():
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(2)
    except Exception:
        user32.SetProcessDPIAware()

    report = {}
    s = ws_connect("127.0.0.1", 8765)
    ws_send(s, {"type": "hello", "name": "again-proof", "protocolVersion": "1"})
    hello = wait_for(s, '"type":"hello"')
    print("hello:", hello)
    report["hello"] = hello

    again_path = os.environ.get("AGAIN_VST3") or AGAIN_DEFAULT
    ws_send(s, {"type": "load", "path": again_path})
    loaded = wait_for(s, '"type":"loaded"')
    print("loaded:", loaded)
    report["loaded"] = loaded
    if not loaded:
        print("FAIL: could not load again.vst3")
        return 1
    j = json.loads(loaded)
    plugin_id = j["id"]

    ws_send(s, {"type": "editor", "id": plugin_id, "action": "open"})
    editor_reply = wait_for(s, '"type":"editor"')
    print("editor reply:", editor_reply)
    report["editor_reply"] = editor_reply

    time.sleep(2.0)

    hwnd = user32.FindWindowW("PrintPianoVst3Editor", None)
    report["hwnd"] = int(hwnd) if hwnd else None
    print("FindWindowW(PrintPianoVst3Editor):", hwnd)
    if not hwnd:
        print("FAIL: editor window not found")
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
    print("window:", json.dumps(info, indent=2, ensure_ascii=False)[:3000])

    user32.SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW)
    time.sleep(0.6)
    bbox = (rect.left, rect.top, rect.right, rect.bottom)
    img = ImageGrab.grab(bbox=bbox)
    out_png = os.path.join(OUT_DIR, "again_editor_screenshot.png")
    img.save(out_png)
    report["screenshot"] = out_png
    report["screenshot_size"] = list(img.size)
    colors = img.convert("RGB").getcolors(maxcolors=1000000)
    report["distinct_colors"] = len(colors) if colors else -1
    print("screenshot:", out_png, img.size, "distinct_colors:", report["distinct_colors"])

    s.close()
    report["socket_closed"] = True
    time.sleep(1.0)
    hwnd_after = user32.FindWindowW("PrintPianoVst3Editor", None)
    report["hwnd_after_disconnect"] = int(hwnd_after) if hwnd_after else None
    print("hwnd after disconnect:", hwnd_after)

    vstgui_child = any(c["class"].startswith("VSTGUI") and c["visible"] for c in kids)
    report["vstgui_child_visible"] = vstgui_child

    out_txt = os.path.join(OUT_DIR, "again_editor_proof.json")
    with open(out_txt, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, ensure_ascii=False)
    print("report saved:", out_txt)

    ok = (
        info["visible"]
        and vstgui_child
        and bool(hwnd_after)
        and report["distinct_colors"] > 20
    )
    print("RESULT:", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
