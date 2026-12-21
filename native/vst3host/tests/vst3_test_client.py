#!/usr/bin/env python3
"""Minimal raw WebSocket client (RFC 6455) for PrintPiano VST3 host smoke test."""
import socket, base64, hashlib, os, struct, json, sys, time

HOST, PORT = "127.0.0.1", 8765

def ws_connect():
    s = socket.create_connection((HOST, PORT), timeout=5)
    key = base64.b64encode(os.urandom(16)).decode()
    req = (
        f"GET / HTTP/1.1\r\n"
        f"Host: {HOST}:{PORT}\r\n"
        f"Upgrade: websocket\r\n"
        f"Connection: Upgrade\r\n"
        f"Sec-WebSocket-Key: {key}\r\n"
        f"Sec-WebSocket-Version: 13\r\n\r\n"
    )
    s.sendall(req.encode())
    buf = b""
    while b"\r\n\r\n" not in buf:
        chunk = s.recv(1)
        if not chunk:
            raise RuntimeError("handshake failed: connection closed")
        buf += chunk
    head = buf.decode("latin1")
    status = head.split("\r\n")[0]
    if "101" not in status:
        raise RuntimeError(f"handshake failed: {status}")
    # Give the server a moment to register the client socket in its clients list.
    time.sleep(0.3)
    return s

def ws_send_text(s, text):
    data = text.encode("utf-8")
    frame = bytearray()
    frame.append(0x81)
    mask = os.urandom(4)
    n = len(data)
    if n < 126:
        frame.append(0x80 | n)
    elif n < 65536:
        frame.append(0x80 | 126)
        frame += struct.pack(">H", n)
    else:
        frame.append(0x80 | 127)
        frame += struct.pack(">Q", n)
    frame += mask
    frame += bytes(b ^ mask[i % 4] for i, b in enumerate(data))
    s.sendall(frame)

def ws_recv_text(s, timeout=3.0):
    s.settimeout(timeout)
    try:
        hdr = b""
        while len(hdr) < 2:
            c = s.recv(2 - len(hdr))
            if not c:
                return None
            hdr += c
        b0, b1 = hdr[0], hdr[1]
        opcode = b0 & 0x0F
        masked = b1 & 0x80
        length = b1 & 0x7F
        if length == 126:
            ext = s.recv(2)
            length = struct.unpack(">H", ext)[0]
        elif length == 127:
            ext = s.recv(8)
            length = struct.unpack(">Q", ext)[0]
        mask = s.recv(4) if masked else None
        payload = b""
        while len(payload) < length:
            c = s.recv(length - len(payload))
            if not c:
                break
            payload += c
        if masked:
            payload = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
        if opcode == 0x8:
            return None
        if opcode == 0x9:
            pong = bytearray([0x8A, len(payload)]) + payload
            s.sendall(pong)
            return ws_recv_text(s, timeout)
        return payload.decode("utf-8", "replace")
    except socket.timeout:
        return None
    except Exception as e:
        print("recv error:", e)
        return None

def drain(s, total=2.0):
    """Collect all messages for a while, return list of text."""
    msgs = []
    deadline = time.time() + total
    while time.time() < deadline:
        msg = ws_recv_text(s, timeout=0.5)
        if msg is None:
            if time.time() > deadline:
                break
            continue
        msgs.append(msg)
    return msgs

def main():
    print("Connecting to ws://%s:%d ..." % (HOST, PORT))
    s = ws_connect()
    print("Connected.")

    # 1. hello
    ws_send_text(s, json.dumps({"type": "hello", "name": "printpiano-test", "protocolVersion": "1"}))
    msgs = drain(s, total=1.5)
    print("hello replies:", msgs)

    # 2. scan (empty path -> default common VST3 dir)
    ws_send_text(s, json.dumps({"type": "scan", "path": ""}))
    msgs = drain(s, total=4.0)
    scans = []
    for m in msgs:
        print("<< scan:", m[:400])
        try:
            j = json.loads(m)
            if j.get("type") == "scan":
                scans = j.get("plugins", [])
        except Exception:
            pass
    print("Scanned %d plugins." % len(scans))
    for p in scans:
        print("  -", p.get("id"), p.get("name"), "instr=", p.get("isInstrument"), "editor=", p.get("hasEditor"))

    # 3. load the BARK plugin
    target = None
    for p in scans:
        if "BARK" in p.get("name", "").upper():
            target = p
            break
    if not target and scans:
        target = scans[0]
    if not target:
        print("No plugin found in scan; skipping load.")
        s.close()
        return

    print("Loading:", target.get("name"), target.get("path"))
    ws_send_text(s, json.dumps({"type": "load", "path": target.get("path"), "id": target.get("id")}))
    msgs = drain(s, total=3.0)
    print("load replies:", msgs)

    iid = None
    for m in msgs:
        try:
            j = json.loads(m)
            if j.get("type") == "loaded":
                iid = j.get("id")
        except Exception:
            pass
    if not iid:
        print("No loaded id received; cannot send notes.")
        s.close()
        return

    print("Sending notes to instance", iid)
    ws_send_text(s, json.dumps({"type": "note", "id": iid, "channel": 0, "note": 60, "velocity": 0.8, "gate": True}))
    # let the render loop process
    for j in range(30):
        for k in range(80000):
            pass
    # note off
    ws_send_text(s, json.dumps({"type": "note", "id": iid, "channel": 0, "note": 60, "velocity": 0.8, "gate": False}))
    for j in range(10):
        for k in range(50000):
            pass
    msgs = drain(s, total=1.0)
    print("post-note messages:", msgs)
    print("Done. Check native/vst3host/debug.log for errors.")
    s.close()

if __name__ == "__main__":
    main()