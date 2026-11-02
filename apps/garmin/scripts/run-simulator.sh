#!/usr/bin/env bash
# pnpm garmin: builds this checkout's watch face and runs it on a simulated
# Forerunner 955 (or $DEVICE). The simulator has no GPS fix, so give the
# face a place under File → Edit Persistent Storage → Edit
# Application.Properties data, with UseManualLocation on; Settings → Low
# Power Mode puts it to sleep, which is when its partial updates run.
set -euo pipefail
# shellcheck source=sdk.sh
source "$(dirname "${BASH_SOURCE[0]}")/sdk.sh"

"$SDK_BIN/monkeyc" -f "$GARMIN_DIR/monkey.jungle" -d "$DEVICE" -w \
  -y "$KEY" -o "$GARMIN_DIR/build/HorizonTime.prg"
start_simulator
"$SDK_BIN/monkeydo" "$GARMIN_DIR/build/HorizonTime.prg" "$DEVICE"
