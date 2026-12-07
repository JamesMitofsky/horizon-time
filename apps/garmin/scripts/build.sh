#!/usr/bin/env bash
# pnpm garmin-build: a release build of the watch face for one watch, the
# Forerunner 965 unless DEVICE names another (see sdk.sh), into
# build/HorizonTime-<device>.prg, to sideload by copying it into GARMIN/APPS
# on that watch over USB. A .prg holds one watch's fonts, so it's named for
# the watch it's for. With IQ=1, also build/HorizonTime.iq, the package the
# Connect IQ Store takes, for every watch in manifest.xml.
set -euo pipefail
# shellcheck source=sdk.sh
source "$(dirname "${BASH_SOURCE[0]}")/sdk.sh"

"$SDK_BIN/monkeyc" -f "$GARMIN_DIR/monkey.jungle" -d "$DEVICE" -r -w \
  -y "$KEY" -o "$GARMIN_DIR/build/HorizonTime-$DEVICE.prg"
echo "Built build/HorizonTime-$DEVICE.prg for $DEVICE."

if [ "${IQ:-}" = 1 ]; then
  "$SDK_BIN/monkeyc" -f "$GARMIN_DIR/monkey.jungle" -e -r -w \
    -y "$KEY" -o "$GARMIN_DIR/build/HorizonTime.iq"
  echo "Built build/HorizonTime.iq for the Connect IQ Store."
fi
