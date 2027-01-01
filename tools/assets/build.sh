#!/bin/sh
set -e
command -v uv >/dev/null || { echo "Install uv first: https://docs.astral.sh/uv/" >&2; exit 1; }
PY="uv run -q --with numpy --with scipy --with pillow python"
cd "$(dirname "$0")"
python3 fetch.py
if [ "$1" = sky ]; then $PY sky.py; $PY pack.py none
elif [ "$1" = scan ]; then $PY scan.py
elif [ $# -gt 0 ]; then $PY pack.py "$@"
else $PY sky.py; $PY pack.py; $PY scan.py; fi
du -sh ../../public/world/* ../../public/world/models/*
