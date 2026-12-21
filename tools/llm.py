"""Helper for orchestration: sends a task to the local qwen4-35b model.

Usage:
    python tools/llm.py PROMPT_FILE [--out RESPONSE_FILE] [--system SYS_FILE]
    python tools/llm.py "inline prompt"

- Reads the prompt from a file (UTF-8) or from the command line.
- Sends it to http://127.0.0.1:8023/v1/chat/completions (OpenAI-compatible).
- Prints only the response content to stdout (without reasoning).
- Returns a non-zero exit code on HTTP/network errors.
"""
import json
import sys
import urllib.request
import urllib.error

BASE_URL = "http://127.0.0.1:8023/v1"
MODEL = "qwen4-35b"


def read_arg(path_or_inline: str) -> str:
    try:
        with open(path_or_inline, "r", encoding="utf-8") as f:
            return f.read()
    except OSError:
        return path_or_inline


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__, file=sys.stderr)
        return 2
    prompt = read_arg(sys.argv[1])
    system = None
    out = None
    max_tokens = 16000
    temperature = 0.2
    args = sys.argv[2:]
    i = 0
    while i < len(args):
        a = args[i]
        if a == "--out" and i + 1 < len(args):
            out = args[i + 1]
            i += 2
        elif a == "--system" and i + 1 < len(args):
            system = read_arg(args[i + 1])
            i += 2
        elif a == "--max-tokens" and i + 1 < len(args):
            max_tokens = int(args[i + 1])
            i += 2
        elif a == "--temperature" and i + 1 < len(args):
            temperature = float(args[i + 1])
            i += 2
        else:
            print(f"unknown argument: {a}", file=sys.stderr)
            return 2

    messages = []
    if system:
        messages.append({"role": "system", "content": system})
    messages.append({"role": "user", "content": prompt})

    body = {
        "model": MODEL,
        "messages": messages,
        "max_tokens": max_tokens,
        "temperature": temperature,
    }
    req = urllib.request.Request(
        BASE_URL + "/chat/completions",
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=1800) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code}: {e.read().decode('utf-8', 'replace')[:2000]}", file=sys.stderr)
        return 1
    except Exception as e:  # noqa: BLE001
        print(f"network error: {e}", file=sys.stderr)
        return 1

    choice = data.get("choices", [{}])[0]
    msg = choice.get("message", {})
    content = msg.get("content", "")
    if out:
        with open(out, "w", encoding="utf-8", newline="\n") as f:
            f.write(content)
    usage = data.get("usage", {})
    print(content)
    print(
        f"[llm] finish={choice.get('finish_reason')} tokens={usage.get('total_tokens')}",
        file=sys.stderr,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
