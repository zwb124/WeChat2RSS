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
SERVER_PID=""
cleanup() {
  trap - EXIT INT TERM
  if [ -n "$SERVER_PID" ]; then
    kill -TERM "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  kill -TERM "$BRIDGE_PID" 2>/dev/null || true
  wait "$BRIDGE_PID" 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

# Do not start the API server until the local WeRead bridge is accepting requests.
attempt=0
until node --input-type=module -e 'const base = process.env.PLATFORM_URL || "http://127.0.0.1:4100"; try { const response = await fetch(new URL("/health", base)); if (!response.ok) process.exit(1); } catch { process.exit(1); }'; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 20 ]; then
    echo "[WeChat2RSS] Local platform bridge did not become ready" >&2
    exit 1
  fi
  sleep 1
done

./docker-bootstrap.sh &
SERVER_PID=$!
set +e
wait "$SERVER_PID"
status=$?
set -e
SERVER_PID=""
exit "$status"
