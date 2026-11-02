#!/usr/bin/env bash
# pnpm garmin-build: a release build of the watch face for the Forerunner 955,
# build/HorizonTime.prg, to sideload by copying it into GARMIN/APPS on the
# watch over USB. With IQ=1, also build/HorizonTime.iq, the package the
# Connect IQ Store takes, built for every product in manifest.xml.
set -euo pipefail
# shellcheck source=sdk.sh
source "$(dirname "${BASH_SOURCE[0]}")/sdk.sh"

"$SDK_BIN/monkeyc" -f "$GARMIN_DIR/monkey.jungle" -d "$DEVICE" -r -w \
  -y "$KEY" -o "$GARMIN_DIR/build/HorizonTime.prg"
echo "Built build/HorizonTime.prg for $DEVICE."

if [ "${IQ:-}" = 1 ]; then
  "$SDK_BIN/monkeyc" -f "$GARMIN_DIR/monkey.jungle" -e -r -w \
    -y "$KEY" -o "$GARMIN_DIR/build/HorizonTime.iq"
  echo "Built build/HorizonTime.iq for the Connect IQ Store."
fi
