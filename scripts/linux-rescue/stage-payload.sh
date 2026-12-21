#!/usr/bin/env bash
# Stage a relocatable headless OPBS payload directory for Linux rescue media
# and the QEMU payload proof.
#
# Usage: scripts/linux-rescue/stage-payload.sh <outdir> [node-binary]
#
# Layout (same shape as the WinPE payload, minus Electron):
#   <outdir>/node
#   <outdir>/bin/opbs
#   <outdir>/dist/...
#   <outdir>/node_modules/{fzstd,zstdify}
#   <outdir>/src/native/build/Release/opbs_native.node
set -euo pipefail

if [ "$#" -lt 1 ]; then
  echo "usage: $0 <outdir> [node-binary]" >&2
  exit 2
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
OUT_DIR="$1"
NODE_BIN="${2:-${NODE_BIN:-$(command -v node || true)}}"

if [ -z "$NODE_BIN" ] || [ ! -x "$NODE_BIN" ]; then
  echo "error: node binary not found (pass it as the second argument or set NODE_BIN)" >&2
  exit 1
fi
NODE_BIN="$(cd "$(dirname "$NODE_BIN")" && pwd)/$(basename "$NODE_BIN")"

for required in \
  "$REPO_ROOT/bin/opbs" \
  "$REPO_ROOT/dist/cli/index.js" \
  "$REPO_ROOT/dist/zstdify.cjs" \
  "$REPO_ROOT/src/native/build/Release/opbs_native.node" \
  "$REPO_ROOT/node_modules/fzstd" \
  "$REPO_ROOT/node_modules/zstdify"; do
  if [ ! -e "$required" ]; then
    echo "error: missing $required (run npm ci && npm run build:native && npm run build:codec && npm run build:main)" >&2
    exit 1
  fi
done

rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR/bin" "$OUT_DIR/node_modules" "$OUT_DIR/src/native/build/Release"
cp "$REPO_ROOT/bin/opbs" "$OUT_DIR/bin/opbs"
cp -R "$REPO_ROOT/dist" "$OUT_DIR/dist"
cp "$REPO_ROOT/src/native/build/Release/opbs_native.node" "$OUT_DIR/src/native/build/Release/opbs_native.node"
cp -R "$REPO_ROOT/node_modules/fzstd" "$OUT_DIR/node_modules/fzstd"
cp -R "$REPO_ROOT/node_modules/zstdify" "$OUT_DIR/node_modules/zstdify"
cp -L "$NODE_BIN" "$OUT_DIR/node"
chmod +x "$OUT_DIR/node" "$OUT_DIR/bin/opbs"
