#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
LOG_DIR="$HOME/.codexgram/logs"
mkdir -p "$LOG_DIR"

cd "$REPO_DIR"

if [ -f .env ]; then
  set -a
  source .env
  set +a
fi

exec /usr/bin/env node dist/index.js
