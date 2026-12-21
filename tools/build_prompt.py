"""Build a task prompt by replacing <<<FILE path>>> with the file content.

Usage: python tools/build_prompt.py TEMPLATE.md > final_prompt.md
"""
import pathlib
import re
import sys


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__, file=sys.stderr)
        return 2
    template = pathlib.Path(sys.argv[1]).read_text(encoding="utf-8")
    root = pathlib.Path(__file__).resolve().parent.parent

    def replace(match):
        path = match.group(1).strip()
        p = root / path
        try:
            content = p.read_text(encoding="utf-8")
        except OSError as e:
            return f"[ERROR reading {path}: {e}]"
        return f"<<<CONTENT {path}>>>\n{content}\n<<<END {path}>>>"

    out = re.sub(r"<<<FILE ([\w./-]+)>>>", replace, template)
    sys.stdout.write(out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
