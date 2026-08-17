#!/usr/bin/env bash
# Idempotent repository bootstrap for the domomo Cloud Agent environment.
# Installs the Bun runtime and PostgreSQL if missing, installs JS dependencies,
# and initializes the development database cluster + schema from initdb.d.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_DIR"

# --- Bun runtime (matches the oven/bun base image used in production) ---
if ! command -v bun >/dev/null 2>&1; then
  echo "Installing Bun..."
  TMP="$(mktemp -d)"
  curl -fsSL -o "$TMP/bun.zip" \
    https://github.com/oven-sh/bun/releases/latest/download/bun-linux-x64.zip
  unzip -oq "$TMP/bun.zip" -d "$TMP"
  sudo install -m 755 "$TMP/bun-linux-x64/bun" /usr/local/bin/bun
  sudo ln -sf /usr/local/bin/bun /usr/local/bin/bunx
  rm -rf "$TMP"
fi
echo "Bun $(bun --version)"

# --- PostgreSQL server (Ubuntu repos ship the 16.x series expected here) ---
if ! ls /usr/lib/postgresql/*/bin/postgres >/dev/null 2>&1; then
  echo "Installing PostgreSQL..."
  sudo DEBIAN_FRONTEND=noninteractive apt-get update -qq
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y postgresql postgresql-contrib
fi

# --- JavaScript dependencies ---
echo "Installing JS dependencies..."
bun install --frozen-lockfile

# Ensure the git-based @elysiajs/jwt dependency is built and importable.
"$REPO_DIR/.cursor/vendor-jwt.sh"

# --- Database cluster + schema ---
"$REPO_DIR/.cursor/db-init.sh"

echo "Install complete."
