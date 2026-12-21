#!/usr/bin/env bash
# Backup and restore verification helper for RemoteX.
# Modes:
#   Default (requires operator DATABASE_URL): runs logical pg_dump + SHA-256 + pg_restore --list verification.
#   --local-drill <work_dir>: runs a deterministic local snapshot/wipe/checksum/restore drill
#                             to verify backup mechanics without touching live Supabase.
set -euo pipefail

if [[ "${1:-}" == "--local-drill" ]]; then
  WORK_DIR="${2:-}"
  if [[ -z "$WORK_DIR" ]]; then
    echo "Usage: $0 --local-drill <work_dir>" >&2
    exit 2
  fi
  mkdir -p "$WORK_DIR/live" "$WORK_DIR/backup"
  START_MS="$(node -e 'console.log(Date.now())')"

  cat > "$WORK_DIR/live/state.json" <<'EOF'
{"schemaVersion":"0006","tables":["users","organizations","devices","sessions","audit_logs"],"checksumSeed":"remotex-dr-drill"}
EOF

  SNAPSHOT_FILE="$WORK_DIR/backup/remotex-drill.snapshot.json"
  cp "$WORK_DIR/live/state.json" "$SNAPSHOT_FILE"
  SNAPSHOT_TS="$(node -e 'console.log(Math.floor(Date.now()/1000))')"
  EXPECTED_HASH="$(shasum -a 256 "$SNAPSHOT_FILE" | awk '{print $1}')"
  echo "$EXPECTED_HASH  $SNAPSHOT_FILE" > "${SNAPSHOT_FILE}.sha256"

  # Simulate loss of live state
  rm -f "$WORK_DIR/live/state.json"
  if [[ -f "$WORK_DIR/live/state.json" ]]; then
    echo "Failed to clear simulated live target" >&2
    exit 1
  fi

  # Verify integrity before restoring
  ACTUAL_HASH="$(shasum -a 256 "$SNAPSHOT_FILE" | awk '{print $1}')"
  if [[ "$EXPECTED_HASH" != "$ACTUAL_HASH" ]]; then
    echo "Checksum mismatch during restore drill" >&2
    exit 1
  fi

  cp "$SNAPSHOT_FILE" "$WORK_DIR/live/state.json"
  RESTORED_HASH="$(shasum -a 256 "$WORK_DIR/live/state.json" | awk '{print $1}')"
  if [[ "$EXPECTED_HASH" != "$RESTORED_HASH" ]]; then
    echo "Restored state hash mismatch" >&2
    exit 1
  fi

  END_MS="$(node -e 'console.log(Date.now())')"
  NOW_TS="$(node -e 'console.log(Math.floor(Date.now()/1000))')"
  RPO_SECONDS="$((NOW_TS - SNAPSHOT_TS))"
  RTO_MS="$((END_MS - START_MS))"
  echo "{\"mode\":\"local_drill\",\"checksumVerified\":true,\"rpoSeconds\":${RPO_SECONDS},\"rtoMs\":${RTO_MS},\"sha256\":\"${RESTORED_HASH}\"}"
  exit 0
fi

BACKUP_DIR="${BACKUP_DIR:-/var/backups/remotex}"
mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

if [[ -n "${DATABASE_URL:-}" ]]; then
  DUMP_FILE="$BACKUP_DIR/remotex-supabase-${STAMP}.dump"
  pg_dump --format=custom --no-owner "$DATABASE_URL" > "$DUMP_FILE"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$DUMP_FILE" > "${DUMP_FILE}.sha256"
  else
    shasum -a 256 "$DUMP_FILE" > "${DUMP_FILE}.sha256"
  fi
  pg_restore --list "$DUMP_FILE" > "${DUMP_FILE}.toc"
  echo "Verified logical dump and TOC created: $DUMP_FILE"
else
  echo "DATABASE_URL not set; skipping Supabase pg_dump."
fi
