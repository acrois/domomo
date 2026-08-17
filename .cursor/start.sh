#!/usr/bin/env bash
# Per-boot startup: ensure the domomo PostgreSQL server is running. The app
# itself runs as a visible process via the "domomo" terminal.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source "$REPO_DIR/.cursor/db.sh"

# The cluster is normally created during install (and baked into the build
# snapshot); recreate it here as a fallback for a just-in-time boot.
if [ ! -s "$PGDATA/PG_VERSION" ]; then
  "$REPO_DIR/.cursor/db-init.sh"
fi

if "$PGBIN/pg_ctl" --pgdata="$PGDATA" status >/dev/null 2>&1; then
  echo "PostgreSQL already running."
else
  echo "Starting PostgreSQL..."
  "$PGBIN/pg_ctl" --pgdata="$PGDATA" --log="$PGDATA/server.log" -w start
fi

# Readiness check.
"$PGBIN/pg_isready" --host="$PGHOST" --port="$PGPORT" --username="$PGUSER"
