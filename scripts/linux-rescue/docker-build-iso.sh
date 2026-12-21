#!/usr/bin/env bash
# Build the OPBS Rescue Debian live ISO inside a Debian trixie container.
#
# Stages the headless payload from the current checkout (requires dist/ and
# the Linux native addon built) and runs build-iso.sh as root in Docker.
#
# Usage: scripts/linux-rescue/docker-build-iso.sh <output.iso>
set -euo pipefail

if [ "$#" -lt 1 ]; then
  echo "usage: $0 <output.iso>" >&2
  exit 2
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
OUT_DIR="$(mkdir -p "$(dirname "$1")" && cd "$(dirname "$1")" && pwd)"
OUT_ISO_ABS="$OUT_DIR/$(basename "$1")"

command -v docker >/dev/null 2>&1 || { echo "error: docker not found" >&2; exit 1; }

if [ -n "${OPBS_RESCUE_PAYLOAD_HOST:-}" ]; then
  PAYLOAD_HOST="$OPBS_RESCUE_PAYLOAD_HOST"
  CLEAN_PAYLOAD=0
else
  PAYLOAD_HOST="$(mktemp -d "${TMPDIR:-/tmp}/opbs-rescue-payload-XXXXXX")"
  CLEAN_PAYLOAD=1
fi
cleanup() {
  if [ "$CLEAN_PAYLOAD" = "1" ]; then
    rm -rf "$PAYLOAD_HOST"
  fi
}
trap cleanup EXIT

bash "$SCRIPT_DIR/stage-payload.sh" "$PAYLOAD_HOST" >/dev/null

DOCKER_IMAGE="${OPBS_RESCUE_DOCKER_IMAGE:-debian:trixie}"
echo "[opbs-iso] building $OUT_ISO_ABS in $DOCKER_IMAGE"
docker run --rm --privileged \
  -v "$REPO_ROOT:/src:ro" \
  -v "$PAYLOAD_HOST:/payload:ro" \
  -v "$OUT_DIR:/out" \
  "$DOCKER_IMAGE" \
  bash /src/scripts/linux-rescue/build-iso.sh /payload "/out/$(basename "$OUT_ISO_ABS")"
