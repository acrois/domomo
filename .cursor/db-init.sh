#!/usr/bin/env bash
# Create the domomo PostgreSQL cluster (if absent) and load the schema and seed
# data from initdb.d/, mirroring the docker-entrypoint-initdb.d behaviour used
# by the postgres service in docker-compose. Safe to run repeatedly.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source "$REPO_DIR/.cursor/db.sh"

# Initialize a fresh cluster owned by the current OS user (a superuser role
# named "domomo"), using trust auth on localhost for local development.
if [ ! -s "$PGDATA/PG_VERSION" ]; then
  echo "Initializing PostgreSQL cluster at $PGDATA..."
  mkdir -p "$PGDATA"
  "$PGBIN/initdb" --pgdata="$PGDATA" --username="$PGUSER" \
    --auth-local=trust --auth-host=trust --encoding=UTF8 >/dev/null
  cat >> "$PGDATA/postgresql.conf" <<EOF

# domomo development overrides
listen_addresses = 'localhost'
port = $PGPORT
wal_level = logical
# Keep the unix socket inside the cluster dir; the default /var/run/postgresql
# is not writable by a non-root, non-postgres user.
unix_socket_directories = '$PGDATA'
EOF
fi

# Start the server just long enough to create the database and load schema.
STARTED_HERE=0
if ! "$PGBIN/pg_ctl" --pgdata="$PGDATA" status >/dev/null 2>&1; then
  "$PGBIN/pg_ctl" --pgdata="$PGDATA" --log="$PGDATA/init.log" -w start
  STARTED_HERE=1
fi

if ! "$PGBIN/psql" --username="$PGUSER" --dbname=postgres -tAc \
    "SELECT 1 FROM pg_database WHERE datname='$PGDATABASE'" | grep -q 1; then
  echo "Creating database '$PGDATABASE' and loading initdb.d scripts..."
  "$PGBIN/createdb" --username="$PGUSER" "$PGDATABASE"
  for f in "$REPO_DIR"/initdb.d/*.sql; do
    echo "  applying $(basename "$f")"
    "$PGBIN/psql" --username="$PGUSER" --dbname="$PGDATABASE" \
      --set=ON_ERROR_STOP=1 --quiet --file="$f"
  done
else
  echo "Database '$PGDATABASE' already initialized; skipping schema load."
fi

# Leave the cluster as we found it: if this script started it, stop it so the
# per-boot start script owns the running server lifecycle.
if [ "$STARTED_HERE" = "1" ]; then
  "$PGBIN/pg_ctl" --pgdata="$PGDATA" -w stop
fi
