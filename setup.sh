#!/usr/bin/env sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$SCRIPT_DIR"

if ! command -v node >/dev/null 2>&1; then
  echo "Eroare: Node.js 22.12+ nu este instalat."
  echo "Descarcă versiunea LTS de la https://nodejs.org/"
  exit 1
fi

node scripts/setup.mjs "$@"
