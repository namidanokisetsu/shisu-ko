#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
if [[ ! ${1:-} =~ ^[a-p]{32}$ ]]; then
  echo "Pass the 32-letter ID of Shisu-ko subtitle controls from chrome://extensions." >&2
  exit 1
fi
export SHISUKO_WORDCEL_ORIGIN="chrome-extension://$1"
export SHISUKO_WORDCEL_LOOKUP="${SHISUKO_WORDCEL_LOOKUP:-$HOME/.shisu-ko/wordcel-lookup}"
export SHISUKO_WORDCEL_DICTIONARIES="${SHISUKO_WORDCEL_DICTIONARIES:-$HOME/Library/Application Support/org.Wordcel.Wordcel-Rust-Dev/dictionaries}"
[[ -x "$SHISUKO_WORDCEL_LOOKUP" && -d "$SHISUKO_WORDCEL_DICTIONARIES" ]] || {
  echo "Complete the Rust Wordcel setup in local/MAC-SETUP.md first." >&2
  exit 1
}
legacy="$PWD/../wordcel/.venv/bin/python"
if [[ -z ${SHISUKO_WORDCEL_PYTHON:-} && -x "$legacy" ]]; then
  export SHISUKO_WORDCEL_PYTHON="$legacy"
fi
exec "$HOME/.shisu-ko/venv/bin/python" local/shisu-ko-server.py --language tr --anki-sync off --mine auto --mine-picture on --no-update "${@:2}"
