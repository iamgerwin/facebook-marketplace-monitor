#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")/.."
set -a
. "${MONITOR_ENV:-$HOME/.config/marketplace/monitor.env}"
set +a
: "${WATCH_CONFIG:?Set WATCH_CONFIG}" "${PROFILE_DIR:?Set PROFILE_DIR}"
: "${DISCORD_WEBHOOK_URL:?Set DISCORD_WEBHOOK_URL}" "${HEARTBEAT_URL:?Set HEARTBEAT_URL}"
exec node src/marketplaceMonitor.js --once --require-state --config "$WATCH_CONFIG"
