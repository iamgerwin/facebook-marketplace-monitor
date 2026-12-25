#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")/.."
env_file=${MONITOR_ENV:-$HOME/.config/marketplace/monitor.env}
# The settings file is executed as shell code. Reject shared or foreign files
# before sourcing them. Ubuntu uses GNU stat; macOS uses BSD stat.
permissions=$(stat -c '%u:%a' "$env_file" 2>/dev/null || stat -f '%u:%Lp' "$env_file" 2>/dev/null || true)
owner=$(id -u)
if [ ! -f "$env_file" ] || [ -L "$env_file" ] || {
  [ "$permissions" != "$owner:600" ] && [ "$permissions" != "$owner:400" ]
}; then
  echo "$(date -u '+%Y-%m-%dT%H:%M:%SZ') Use a regular monitor.env owned by the service user with mode 600 or 400." >&2
  exit 5
fi
set -a
. "$env_file"
set +a
: "${WATCH_CONFIG:?Set WATCH_CONFIG}" "${PROFILE_DIR:?Set PROFILE_DIR}"
: "${DISCORD_WEBHOOK_URL:?Set DISCORD_WEBHOOK_URL}" "${HEARTBEAT_URL:?Set HEARTBEAT_URL}"
exec node src/marketplaceMonitor.js --once --require-state --config "$WATCH_CONFIG"
