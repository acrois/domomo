#!/usr/bin/env bash
# Shared PostgreSQL configuration for the domomo development database.
# A self-contained cluster is created under $HOME so the app can run without
# Docker and without root at runtime. Values mirror the credentials in .env,
# which bun auto-loads and the app falls back to for its connection string.
set -euo pipefail

PG_MAJOR="${PG_MAJOR:-16}"
export PGBIN="/usr/lib/postgresql/${PG_MAJOR}/bin"
export PGDATA="${PGDATA:-$HOME/.domomo/pgdata}"
export PGPORT="${PGPORT:-5432}"
export PGHOST="${PGHOST:-localhost}"
export PGUSER="${PGUSER:-domomo}"
export PGDATABASE="${PGDATABASE:-domomo}"
