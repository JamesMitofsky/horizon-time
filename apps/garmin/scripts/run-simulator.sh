#!/usr/bin/env bash
# pnpm garmin: builds this checkout's watch face and runs it in the
# simulator, on the Forerunner 965 or the watch DEVICE names (see sdk.sh):
# DEVICE=fr265s pnpm garmin. The build goes to build/HorizonTime-sim.prg, so
# it never replaces a release build pnpm garmin-build makes for a watch.
#
# The simulator has no GPS fix, so give the face a place under File → Edit
# Persistent Storage → Edit Application.Properties data, with
# UseManualLocation on. Settings → Low Power Mode puts it to sleep, into its
# always-on view.
set -euo pipefail
# shellcheck source=sdk.sh
source "$(dirname "${BASH_SOURCE[0]}")/sdk.sh"

prg="$GARMIN_DIR/build/HorizonTime-sim.prg"
"$SDK_BIN/monkeyc" -f "$GARMIN_DIR/monkey.jungle" -d "$DEVICE" -w \
  -y "$KEY" -o "$prg"
echo "Running on a simulated $DEVICE."
start_simulator
"$SDK_BIN/monkeydo" "$prg" "$DEVICE"
