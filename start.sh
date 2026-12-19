#!/bin/sh
set -eu

# Preserve existing installations created before the WeChat2RSS database rename.
OLD_DB="/app/data/wewe-rss.db"
NEW_DB="/app/data/wechat2rss.db"
if [ -f "$OLD_DB" ] && [ ! -f "$NEW_DB" ]; then
  echo "[WeChat2RSS] Migrating existing SQLite database filename"
  mv "$OLD_DB" "$NEW_DB"
fi

node /opt/wechat2rss/platform-bridge.mjs &
BRIDGE_PID=$!
cleanup() { kill "$BRIDGE_PID" 2>/dev/null || true; }
trap cleanup EXIT INT TERM
./docker-bootstrap.sh
