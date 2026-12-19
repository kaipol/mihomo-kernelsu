#!/usr/bin/env sh
set -eu
ROOT=$(CDPATH='' cd "$(dirname "$0")" && pwd)
if command -v python >/dev/null 2>&1 && python -I -c 'import sys;assert sys.version_info >= (3,9)' 2>/dev/null; then
    PY=python
else
    PY=python3
fi
if [ "${1:-}" = --fetch ]; then
    "$PY" -I "$ROOT/tools/fetch.py"
    shift
fi
exec "$PY" -I "$ROOT/tools/package.py" "$@"
