"""Independent runtime proof of the WASAPI audio path.

Captures the default render endpoint with WASAPI loopback, sends a MIDI
note-on to the TestSine VST3 plug-in loaded in the PrintPiano host over
WebSocket, and verifies that a tone actually reaches the audio device.

Flow:
  1. connect WS, load TestSine.vst3 (id from "loaded" reply)
  2. start WASAPI loopback capture on the default render device
  3. capture baseline (silence) for ~0.6 s
  4. send note on (note 69 = A4)
  5. capture ~1.5 s, then send note off
  6. analyse RMS + dominant FFT peak; save
     native/vst3host/tests/out/audio_capture.wav (override with PRINTPIANO_PROOF_OUT)

By default the loopback capture uses the system default render endpoint. Set
PRINTPIANO_LOOPBACK_DEVICE to a substring of the endpoint friendly name (for
example "NVIDIA" or "USB") to capture another device, e.g. when the host's
output is routed to a different endpoint by Windows' per-app output setting.
"""
import base64
import ctypes
import json
import os
import socket
import struct
import sys
import time
import uuid
import wave
from ctypes import wintypes, POINTER, byref

import numpy as np

# Resolve paths relative to the repository so the script can be run from any
# working directory. Override the output directory with PRINTPIANO_PROOF_OUT.
REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
OUT_DIR = os.environ.get(
    "PRINTPIANO_PROOF_OUT",
    os.path.join(REPO_ROOT, "native", "vst3host", "tests", "out"),
)
os.makedirs(OUT_DIR, exist_ok=True)
TESTSINE_DEFAULT = os.path.expandvars(r"%LOCALAPPDATA%\Programs\Common\VST3\TestSine.vst3")

ole32 = ctypes.windll.ole32
ole32.CoInitializeEx.argtypes = [ctypes.c_void_p, wintypes.DWORD]
ole32.CoInitializeEx.restype = ctypes.c_long
ole32.CoCreateInstance.argtypes = [ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD,
                                    ctypes.c_void_p, POINTER(ctypes.c_void_p)]
ole32.CoCreateInstance.restype = ctypes.c_long
ole32.CoTaskMemFree.argtypes = [ctypes.c_void_p]


class GUID(ctypes.Structure):
    _fields_ = [("Data1", wintypes.DWORD), ("Data2", wintypes.WORD),
                ("Data3", wintypes.WORD), ("Data4", ctypes.c_ubyte * 8)]


def guid(s):
    g = GUID()
    ctypes.memmove(ctypes.byref(g), uuid.UUID(s).bytes_le, 16)
    return g


CLSID_MMDeviceEnumerator = guid("BCDE0395-E52F-467C-8E3D-C4579291692E")
IID_IMMDeviceEnumerator = guid("A95664D2-9614-4F35-A746-DE8DB63617E6")
IID_IAudioClient = guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2")
IID_IAudioCaptureClient = guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317")

CLSCTX_ALL = 23
AUDCLNT_SHAREMODE_SHARED = 0
AUDCLNT_STREAMFLAGS_LOOPBACK = 0x00020000
AUDCLNT_BUFFERFLAGS_SILENT = 0x2


class WAVEFORMATEX(ctypes.Structure):
    _fields_ = [("wFormatTag", wintypes.WORD), ("nChannels", wintypes.WORD),
                ("nSamplesPerSec", wintypes.DWORD), ("nAvgBytesPerSec", wintypes.DWORD),
                ("nBlockAlign", wintypes.WORD), ("wBitsPerSample", wintypes.WORD),
                ("cbSize", wintypes.WORD)]


def com_call(obj, index, restype, argtypes, *args):
    vtbl = ctypes.c_void_p.from_address(obj).value
    fn_addr = ctypes.c_void_p.from_address(vtbl + index * ctypes.sizeof(ctypes.c_void_p)).value
    proto = ctypes.WINFUNCTYPE(restype, ctypes.c_void_p, *argtypes)
    return proto(fn_addr)(obj, *args)


def com_release(obj):
    if obj:
        com_call(obj, 2, ctypes.c_ulong, [])


HR = ctypes.c_long


def check(hr, what):
    if hr != 0:
        raise RuntimeError(f"{what} failed: HRESULT 0x{hr & 0xFFFFFFFF:08X}")
    return hr


class _PROPERTYKEY(ctypes.Structure):
    _fields_ = [("fmtid", GUID), ("pid", wintypes.DWORD)]


def _device_friendly_name(dev_ptr):
    """Return the friendly name of an IMMDevice (or None)."""
    store = ctypes.c_void_p()
    hr = com_call(dev_ptr, 4, HR, [wintypes.DWORD, POINTER(ctypes.c_void_p)],
                  0, ctypes.byref(store))
    if hr != 0 or not store.value:
        return None
    pk = _PROPERTYKEY(guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"), 14)
    buf = ctypes.create_string_buffer(32)
    hr = com_call(store.value, 5, HR, [POINTER(_PROPERTYKEY), ctypes.c_void_p],
                  ctypes.byref(pk), buf)
    com_release(store.value)
    if hr != 0:
        return None
    vt = ctypes.cast(buf, POINTER(ctypes.c_ushort))[0]
    ptr = ctypes.cast(ctypes.addressof(buf) + 8, POINTER(ctypes.c_void_p))[0]
    if vt == 31 and ptr:  # VT_LPWSTR
        return ctypes.wstring_at(ptr)
    return None


def find_render_endpoint(enumerator, needle):
    """Find an active render endpoint whose friendly name contains needle.

    Returns (name, IMMDevice pointer) or (None, None).
    """
    coll = ctypes.c_void_p()
    # IMMDeviceEnumerator::EnumAudioEndpoints(dataFlow=eRender(0),
    #     stateMask=DEVICE_STATE_ACTIVE(1), ppDevices)
    hr = com_call(enumerator, 3, HR,
                  [ctypes.c_int, wintypes.DWORD, POINTER(ctypes.c_void_p)],
                  0, 1, ctypes.byref(coll))
    if hr != 0 or not coll.value:
        return None, None
    count = ctypes.c_int(0)
    com_call(coll.value, 3, HR, [POINTER(ctypes.c_int)], ctypes.byref(count))
    result = (None, None)
    needle_l = needle.lower()
    for i in range(count.value):
        d = ctypes.c_void_p()
        hr = com_call(coll.value, 4, HR,
                      [ctypes.c_int, POINTER(ctypes.c_void_p)], i, ctypes.byref(d))
        if hr != 0 or not d.value:
            continue
        nm = _device_friendly_name(d.value)
        if nm and needle_l in nm.lower():
            result = (nm, d.value)
            break
        com_release(d.value)
    com_release(coll.value)
    return result


class LoopbackCapture:
    def __init__(self):
        self.en = None
        self.dev = None
        self.ac = None
        self.cap = None
        self.fmt_ptr = None
        self.channels = 0
        self.device_name = None
        self.rate = 0
        self.block_align = 0

    def open(self, buffer_seconds=2.0):
        hr = ole32.CoInitializeEx(None, 0)
        if hr not in (0, 1):
            raise RuntimeError(f"CoInitializeEx failed: 0x{hr & 0xFFFFFFFF:08X}")

        en = ctypes.c_void_p()
        check(ole32.CoCreateInstance(ctypes.byref(CLSID_MMDeviceEnumerator), None,
                                     CLSCTX_ALL, ctypes.byref(IID_IMMDeviceEnumerator),
                                     ctypes.byref(en)), "CoCreateInstance(MMDeviceEnumerator)")
        self.en = en.value

        dev = ctypes.c_void_p()
        wanted = os.environ.get("PRINTPIANO_LOOPBACK_DEVICE", "").strip()
        if wanted:
            # Capture a specific render endpoint (substring match on the
            # friendly name, e.g. "NVIDIA" or "USB"). Needed when the
            # application's audio is routed to another device than the system
            # default (Windows per-app output device setting).
            name, dev_ptr = find_render_endpoint(self.en, wanted)
            if not dev_ptr:
                raise RuntimeError(f"no active render endpoint matching {wanted!r}")
            dev.value = dev_ptr
            self.device_name = name
            print(f"capture device: {name}")
        else:
            # eRender = 0, eMultimedia = 1
            check(com_call(self.en, 4, HR, [ctypes.c_int, ctypes.c_int, POINTER(ctypes.c_void_p)],
                           0, 1, ctypes.byref(dev)), "GetDefaultAudioEndpoint")
        self.dev = dev.value

        ac = ctypes.c_void_p()
        check(com_call(self.dev, 3, HR,
                       [POINTER(GUID), wintypes.DWORD, ctypes.c_void_p, POINTER(ctypes.c_void_p)],
                       ctypes.byref(IID_IAudioClient), CLSCTX_ALL, None,
                       ctypes.byref(ac)), "IMMDevice::Activate(IAudioClient)")
        self.ac = ac.value

        fmt = ctypes.c_void_p()
        check(com_call(self.ac, 8, HR, [POINTER(ctypes.c_void_p)], ctypes.byref(fmt)),
              "IAudioClient::GetMixFormat")
        self.fmt_ptr = fmt.value
        wf = WAVEFORMATEX.from_address(fmt.value)
        self.rate = wf.nSamplesPerSec
        self.channels = wf.nChannels
        self.bits = wf.wBitsPerSample
        self.block_align = wf.nBlockAlign
        self.format_tag = wf.wFormatTag
        print(f"mix format: tag={wf.wFormatTag} bits={wf.wBitsPerSample} "
              f"ch={wf.nChannels} rate={wf.nSamplesPerSec} blockAlign={wf.nBlockAlign}")

        duration_100ns = int(buffer_seconds * 10_000_000)
        check(com_call(self.ac, 3, HR,
                       [ctypes.c_int, wintypes.DWORD, ctypes.c_longlong, ctypes.c_longlong,
                        ctypes.c_void_p, ctypes.c_void_p],
                       AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK,
                       duration_100ns, 0, self.fmt_ptr, None),
              "IAudioClient::Initialize(loopback)")

        cap = ctypes.c_void_p()
        check(com_call(self.ac, 14, HR,
                       [POINTER(GUID), POINTER(ctypes.c_void_p)],
                       ctypes.byref(IID_IAudioCaptureClient), ctypes.byref(cap)),
              "IAudioClient::GetService(IAudioCaptureClient)")
        self.cap = cap.value

    def start(self):
        check(com_call(self.ac, 10, HR, []), "IAudioClient::Start")

    def stop(self):
        if self.ac:
            com_call(self.ac, 11, HR, [])

    def read_available(self):
        """Return a list of numpy arrays (frames x channels, float32)."""
        chunks = []
        while True:
            nxt = ctypes.c_uint32(0)
            check(com_call(self.cap, 5, HR, [POINTER(ctypes.c_uint32)], byref(nxt)),
                  "GetNextPacketSize")
            if nxt.value == 0:
                break
            pData = ctypes.c_void_p()
            nFrames = ctypes.c_uint32(0)
            flags = ctypes.c_uint32(0)
            check(com_call(self.cap, 3, HR,
                           [POINTER(ctypes.c_void_p), POINTER(ctypes.c_uint32),
                            POINTER(ctypes.c_uint32), ctypes.c_void_p, ctypes.c_void_p],
                           byref(pData), byref(nFrames), byref(flags), None, None),
                  "IAudioCaptureClient::GetBuffer")
            n = nFrames.value
            if flags.value & AUDCLNT_BUFFERFLAGS_SILENT or not pData.value:
                arr = np.zeros((n, self.channels), dtype=np.float32)
            else:
                raw = ctypes.string_at(pData.value, n * self.block_align)
                arr = np.frombuffer(raw, dtype=np.float32).reshape(-1, self.channels).copy()
            check(com_call(self.cap, 4, HR, [ctypes.c_uint32], n), "ReleaseBuffer")
            chunks.append(arr)
        return chunks

    def capture(self, seconds):
        chunks = []
        end = time.time() + seconds
        while time.time() < end:
            chunks.extend(self.read_available())
            time.sleep(0.005)
        chunks.extend(self.read_available())
        if not chunks:
            return np.zeros((0, self.channels), dtype=np.float32)
        return np.concatenate(chunks, axis=0)

    def close(self):
        try:
            self.stop()
        except Exception:
            pass
        com_release(self.cap)
        com_release(self.ac)
        com_release(self.dev)
        com_release(self.en)
        if self.fmt_ptr:
            ole32.CoTaskMemFree(self.fmt_ptr)
        self.cap = self.ac = self.dev = self.en = None


# --------------------------------------------------------------------------
# Minimal WebSocket client
# --------------------------------------------------------------------------
def ws_connect(host, port):
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.settimeout(5.0)
    s.connect((host, port))
    key = base64.b64encode(b'printpiano-audio').decode()
    req = (f"GET / HTTP/1.1\r\nHost: {host}:{port}\r\nUpgrade: websocket\r\n"
           f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\n"
           f"Sec-WebSocket-Version: 13\r\n\r\n")
    s.sendall(req.encode())
    resp = s.recv(4096)
    if b"101" not in resp:
        raise RuntimeError("ws handshake failed")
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


def wait_for(s, needle, timeout=4.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        msg = ws_recv(s, max(0.1, deadline - time.time()))
        if msg and needle in msg:
            return msg
    return None


def rms(x):
    return float(np.sqrt(np.mean(np.square(x)))) if x.size else 0.0


def dominant_freq(mono, rate):
    if mono.size < 4096:
        return 0.0, 0.0
    n = 1 << int(np.floor(np.log2(min(len(mono), 1 << 17))))
    if n < 4096:
        return 0.0, 0.0
    seg = mono[:n] * np.hanning(n)
    spec = np.abs(np.fft.rfft(seg, n))
    freqs = np.fft.rfftfreq(n, 1.0 / rate)
    lo = int(np.searchsorted(freqs, 30.0))
    hi = int(np.searchsorted(freqs, 4000.0))
    if hi <= lo:
        return 0.0, 0.0
    k = lo + int(np.argmax(spec[lo:hi]))
    peak = float(spec[k])
    # parabolic interpolation around the peak
    if 0 < k < len(spec) - 1:
        a, b, c = spec[k - 1], spec[k], spec[k + 1]
        denom = (a - 2 * b + c)
        delta = 0.5 * (a - c) / denom if denom != 0 else 0.0
        freq = (k + delta) * rate / n
    else:
        freq = freqs[k]
    return float(freq), peak


def save_wav(path, audio, rate):
    """audio: float32 array (frames x channels) in [-1, 1]."""
    pcm = np.clip(audio, -1.0, 1.0)
    pcm16 = (pcm * 32767.0).astype(np.int16)
    with wave.open(path, "wb") as w:
        w.setnchannels(pcm16.shape[1] if pcm16.ndim > 1 else 1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm16.tobytes())


def main():
    report = {}
    s = ws_connect("127.0.0.1", 8765)
    ws_send(s, {"type": "hello", "name": "audio-proof", "protocolVersion": "1"})
    hello = wait_for(s, '"type":"hello"')
    print("hello:", hello)
    report["hello"] = hello

    testin_path = os.environ.get("TESTSINE_VST3") or TESTSINE_DEFAULT
    ws_send(s, {"type": "load", "path": testin_path})
    loaded = wait_for(s, '"type":"loaded"')
    print("loaded:", loaded)
    report["loaded"] = loaded
    if not loaded:
        print("FAIL: load")
        return 1
    plugin_id = json.loads(loaded)["id"]

    cap = LoopbackCapture()
    try:
        cap.open(buffer_seconds=2.0)
        report["mix_format"] = {"rate": cap.rate, "channels": cap.channels,
                                "bits": cap.bits, "tag": cap.format_tag}
        report["capture_device"] = cap.device_name
        cap.start()
        # Let the stream spin up.
        time.sleep(0.3)
        baseline_audio = cap.capture(0.7)
        base_rms = rms(baseline_audio)
        print(f"baseline: frames={len(baseline_audio)} rms={base_rms:.6f}")

        ws_send(s, {"type": "note", "id": plugin_id, "channel": 0,
                    "note": 69, "velocity": 0.8, "gate": True})
        time.sleep(0.15)  # let the MIDI event reach the render thread
        note_audio = cap.capture(1.5)
        ws_send(s, {"type": "note", "id": plugin_id, "channel": 0,
                    "note": 69, "velocity": 0.0, "gate": False})
        note_rms = rms(note_audio)
        print(f"note: frames={len(note_audio)} rms={note_rms:.6f}")

        full = np.concatenate([baseline_audio, note_audio], axis=0)
        save_wav(os.path.join(OUT_DIR, "audio_capture.wav"), full, cap.rate)
    finally:
        cap.close()

    mono = note_audio.mean(axis=1) if note_audio.size else np.zeros(0)
    base_mono = baseline_audio.mean(axis=1) if baseline_audio.size else np.zeros(0)
    peak = float(np.max(np.abs(note_audio))) if note_audio.size else 0.0
    freq, peak_mag = dominant_freq(mono, cap.rate)
    base_freq, _ = dominant_freq(base_mono, cap.rate)

    # The host configures plug-ins with the device mix rate (setSampleRate from
    # the WASAPI mix format), so note 69 renders at exactly 440 Hz.
    expected = 440.0
    report.update({
        "plugin_id": plugin_id,
        "baseline_rms": base_rms,
        "note_rms": note_rms,
        "peak": peak,
        "dominant_freq_hz": freq,
        "baseline_dominant_freq_hz": base_freq,
        "expected_freq_hz": expected,
        "saved_wav": os.path.relpath(os.path.join(OUT_DIR, "audio_capture.wav"), REPO_ROOT),
    })
    print(json.dumps(report, indent=2))

    with open(os.path.join(OUT_DIR, "audio_proof.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)

    tone_ok = note_rms > max(0.01, base_rms * 4.0) and abs(freq - expected) < expected * 0.05
    print("RESULT:", "PASS" if tone_ok else "FAIL")
    return 0 if tone_ok else 1


if __name__ == "__main__":
    sys.exit(main())
