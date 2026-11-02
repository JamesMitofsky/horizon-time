#!/usr/bin/env bash
# pnpm garmin: builds this checkout's watch face and runs it in the
# simulator, on the first of manifest.xml's watches downloaded here (or
# $DEVICE; see sdk.sh). The build goes to build/HorizonTime-sim.prg, so it
# never replaces the release build pnpm garmin-build makes for the watch.
#
# The simulator has no GPS fix, so give the face a place under File → Edit
# Persistent Storage → Edit Application.Properties data, with
# UseManualLocation on. Settings → Low Power Mode puts it to sleep: on the
# 955 that's when its partial updates run, on the 965 its always-on view.
set -euo pipefail
# shellcheck source=sdk.sh
source "$(dirname "${BASH_SOURCE[0]}")/sdk.sh"

prg="$GARMIN_DIR/build/HorizonTime-sim.prg"
"$SDK_BIN/monkeyc" -f "$GARMIN_DIR/monkey.jungle" -d "$DEVICE" -w \
  -y "$KEY" -o "$prg"
echo "Running on a simulated $DEVICE."
start_simulator
"$SDK_BIN/monkeydo" "$prg" "$DEVICE"
