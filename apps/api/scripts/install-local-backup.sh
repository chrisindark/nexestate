#!/bin/sh
# Installs a per-user launchd job that runs `pnpm db:backup` (database dump +
# Supabase Auth users export, with checksums) every 6 hours on this Mac.
# Zero-cost by design: scheduling lives in launchd, dumps stay on this disk.
#
# Usage:
#   apps/api/scripts/install-local-backup.sh              install (+reload) the job
#   apps/api/scripts/install-local-backup.sh --run-now    install, then run once now
#   apps/api/scripts/install-local-backup.sh --uninstall  remove the job
#
# Notes:
# - Runs only while the Mac is awake/logged in; launchd coalesces missed
#   intervals and runs shortly after wake. RPO is therefore ~6h while in use.
# - Re-run after upgrading Node (nvm paths change) so the plist points at the
#   current node binary.
set -euo pipefail

LABEL="com.nexestate.local-backup"
INTERVAL_SECONDS=21600

if [ "$(uname -s)" != "Darwin" ]; then
  echo "This installer is macOS-only (launchd)." >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
API_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
NODE_BIN="$(command -v node || true)"
if [ -z "$NODE_BIN" ]; then
  echo "node not found on PATH; install Node or fix PATH, then re-run." >&2
  exit 1
fi
PATH_VALUE="$(dirname "$NODE_BIN"):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"

PLIST_PATH="$HOME/Library/LaunchAgents/$LABEL.plist"
DOMAIN="gui/$(id -u)"

uninstall_job() {
  launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
  rm -f "$PLIST_PATH"
  echo "Removed $LABEL"
}

case "${1:-}" in
  --uninstall)
    uninstall_job
    exit 0
    ;;
  "" | --run-now) ;;
  *)
    echo "Unknown argument: $1 (expected --uninstall or --run-now)" >&2
    exit 1
    ;;
esac

mkdir -p "$HOME/Library/LaunchAgents" "$API_DIR/.backups"
LOG_PATH="$API_DIR/.backups/backup-launchd.log"

cat > "$PLIST_PATH" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE_BIN</string>
    <string>$API_DIR/scripts/db-backup.mjs</string>
  </array>
  <key>WorkingDirectory</key>
  <string>$API_DIR</string>
  <key>StartInterval</key>
  <integer>$INTERVAL_SECONDS</integer>
  <key>RunAtLoad</key>
  <false/>
  <key>StandardOutPath</key>
  <string>$LOG_PATH</string>
  <key>StandardErrorPath</key>
  <string>$LOG_PATH</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>$PATH_VALUE</string>
  </dict>
</dict>
</plist>
PLIST

launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
launchctl bootstrap "$DOMAIN" "$PLIST_PATH"
launchctl enable "$DOMAIN/$LABEL"

echo "Installed $LABEL -> $PLIST_PATH"
echo "  runs every $((INTERVAL_SECONDS / 3600))h: $NODE_BIN $API_DIR/scripts/db-backup.mjs"
echo "  log: $LOG_PATH"

if [ "${1:-}" = "--run-now" ]; then
  echo "Running once now (kickstart)..."
  launchctl kickstart -k "$DOMAIN/$LABEL"
  echo "Started; watch progress with: tail -f $LOG_PATH"
else
  echo "Next run within $((INTERVAL_SECONDS / 3600))h, or run one now with:"
  echo "  launchctl kickstart -k $DOMAIN/$LABEL"
fi
