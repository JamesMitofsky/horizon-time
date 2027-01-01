#!/usr/bin/env bash
# Builds the firmware and writes it to a connected watch, replacing what runs
# there. REV names the watch's revision: v10, v15, v20 or v3.
set -euo pipefail
cd "$(dirname "$0")/.."
case "${REV:-}" in
  v10 | v15 | v20 | v3) ;;
  *) echo "Name the watch's revision: REV=v10, v15, v20 or v3." >&2; exit 1 ;;
esac
source scripts/port.sh
if ! compgen -G 'backup/*.bin' >/dev/null; then
  echo "No backup of the watch's own firmware yet: run pnpm watchy-backup first." >&2
  exit 1
fi
[ -f include/Place.h ] || echo "No include/Place.h: the face will show the clock alone, in UTC." >&2
exec scripts/pio.sh run -e "$REV" -t upload --upload-port "$port"
