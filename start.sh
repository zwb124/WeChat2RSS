#!/bin/sh
set -eu
node /opt/wechat2rss/platform-bridge.mjs &
BRIDGE_PID=$!
cleanup() { kill "$BRIDGE_PID" 2>/dev/null || true; }
trap cleanup EXIT INT TERM
./docker-bootstrap.sh
