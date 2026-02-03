#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
RUN_BOT="$REPO_DIR/scripts/run-bot.sh"
LOG_DIR="$HOME/.codexgram/logs"
PLIST_OUT="$HOME/Library/LaunchAgents/com.codexgram.plist"

mkdir -p "$LOG_DIR"
mkdir -p "$HOME/Library/LaunchAgents"

sed \
  -e "s|__RUN_BOT__|$RUN_BOT|g" \
  -e "s|__REPO_DIR__|$REPO_DIR|g" \
  -e "s|__LOG_OUT__|$LOG_DIR/codexgram.out.log|g" \
  -e "s|__LOG_ERR__|$LOG_DIR/codexgram.err.log|g" \
  "$SCRIPT_DIR/com.codexgram.plist.template" > "$PLIST_OUT"

chmod +x "$RUN_BOT"

launchctl unload -w "$PLIST_OUT" >/dev/null 2>&1 || true
launchctl load -w "$PLIST_OUT"

echo "Installed: $PLIST_OUT"
