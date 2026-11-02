#!/usr/bin/env bash
# pnpm garmin-test: the watch face's Connect IQ unit tests, in Garmin's
# simulator, against a sample of fixtures/horizon-time.json (see
# scripts/fixture-tests.mjs; FIXTURE_STRIDE=1 takes every case, if the
# simulated watch has the memory). scripts/check-port.mjs checks every case
# without the SDK; this checks what only Garmin's VM can, the port's numbers
# as the watch runs them.
set -euo pipefail
# shellcheck source=sdk.sh
source "$(dirname "${BASH_SOURCE[0]}")/sdk.sh"

node "$GARMIN_DIR/scripts/fixture-tests.mjs"
"$SDK_BIN/monkeyc" -f "$GARMIN_DIR/test.jungle" -d "$DEVICE" --unit-test -w \
  -y "$KEY" -o "$GARMIN_DIR/build/HorizonTimeTests.prg"
start_simulator

# monkeydo's exit status doesn't say whether the tests passed; its summary
# line does.
log="$GARMIN_DIR/build/tests.log"
"$SDK_BIN/monkeydo" "$GARMIN_DIR/build/HorizonTimeTests.prg" "$DEVICE" -t | tee "$log" || true
grep -q '^PASSED' "$log"
