#!/usr/bin/env bash
set -euo pipefail
export PATH="$HOME/.local/node/bin:$PATH"
ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
ENTRY="$ROOT_DIR/dist-mcp/index.mjs"
if [ ! -f "$ENTRY" ]; then
  echo "PyroLab MCP bundle not found at $ENTRY. Building..." >&2
  (cd "$ROOT_DIR" && npm run build:mcp >&2)
fi
exec node "$ENTRY" "$@"
