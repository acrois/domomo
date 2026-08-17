#!/usr/bin/env bash
# Work around a bun limitation with the @elysiajs/jwt dependency.
#
# package.json pins @elysiajs/jwt to a Git branch (a TypeScript package whose
# published entry point is dist/index.js, built by a postinstall that runs a
# nested `bun install`). Under current bun, this git dependency is not
# materialized into node_modules with its own source/built dist, so importing
# it fails at runtime. We rebuild it from the source bun stores in its cache
# and place the result in node_modules. Idempotent: no-op once dist exists.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST="$REPO_DIR/node_modules/@elysiajs/jwt"

if [ -f "$DEST/dist/index.js" ]; then
  exit 0
fi

CACHE="$(find "$HOME/.bun/install/cache" -maxdepth 1 -type d -iname '*elysia-jwt*' 2>/dev/null | head -n1)"
if [ -z "${CACHE:-}" ] || [ ! -f "$CACHE/src/index.ts" ]; then
  echo "ERROR: could not locate @elysiajs/jwt source in the bun cache." >&2
  echo "       Run 'bun install' first so bun downloads the git dependency." >&2
  exit 1
fi

echo "Building @elysiajs/jwt from source..."
rm -rf "$DEST"
mkdir -p "$(dirname "$DEST")"
cp -R "$CACHE" "$DEST"
cd "$DEST"
rm -rf dist node_modules
bun install --ignore-scripts >/dev/null 2>&1
bunx tsc --project tsconfig.esm.json
echo "Built @elysiajs/jwt (dist/index.js)."
