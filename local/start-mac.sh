#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
if [[ ! ${1:-} =~ ^[a-p]{32}$ ]]; then
  echo "Pass the 32-letter ID of Shisu-ko subtitle controls from chrome://extensions." >&2
  exit 1
fi
export SHISUKO_WORDCEL_ORIGIN="chrome-extension://$1"
export SHISUKO_WORDCEL_PYTHON="${SHISUKO_WORDCEL_PYTHON:-$PWD/../wordcel/.venv/bin/python}"
[[ -x "$SHISUKO_WORDCEL_PYTHON" ]] || { echo "Complete the Wordcel setup in local/MAC-SETUP.md first." >&2; exit 1; }
exec "$HOME/.shisu-ko/venv/bin/python" local/shisu-ko-server.py --language tr --anki-sync off --mine auto --mine-picture on --no-update "${@:2}"
