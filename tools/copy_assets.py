#!/usr/bin/env python3
"""Copies the project assets (root) into assets/.

Copies piano.png -> assets/piano.png using shutil.copy2 and prints "OK".
"""

import os
import shutil
import sys

ASSETS = [
    ("piano.png", "piano.png"),
]


def project_root():
    return os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main(argv=None):
    root = os.path.abspath(argv[0] if argv else project_root())
    dest_dir = os.path.join(root, "assets")
    os.makedirs(dest_dir, exist_ok=True)

    missing = []
    for name, target in ASSETS:
        src = os.path.join(root, name)
        dst = os.path.join(dest_dir, target)
        if not os.path.isfile(src):
            missing.append(src)
            continue
        shutil.copy2(src, dst)
        print("copied: %s -> %s" % (src, dst))

    if missing:
        for path in missing:
            print("ERROR: source not found: %s" % path, file=sys.stderr)
        return 1

    print("OK")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
