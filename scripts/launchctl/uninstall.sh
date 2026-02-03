#!/bin/bash
set -euo pipefail

PLIST_OUT="$HOME/Library/LaunchAgents/com.codexgram.plist"

if [ -f "$PLIST_OUT" ]; then
  launchctl unload -w "$PLIST_OUT" >/dev/null 2>&1 || true
  rm -f "$PLIST_OUT"
  echo "Removed: $PLIST_OUT"
else
  echo "Not installed: $PLIST_OUT"
fi
