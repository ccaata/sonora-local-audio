#!/usr/bin/env sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$SCRIPT_DIR"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js 22.12+ is not installed."
  echo "Download the current LTS release from https://nodejs.org/"
  exit 1
fi

node scripts/setup.mjs "$@"
