#!/usr/bin/env bash
# Draws the face on this computer, with no watch: build/preview-*.pbm, one for
# each quarter of a sun cycle, the widest reading, and a day with no crossings.
# Needs the libraries a firmware build downloads.
set -euo pipefail
cd "$(dirname "$0")/.."
gfx="$(find .pio/libdeps -maxdepth 2 -type d -name 'Adafruit GFX Library*' 2>/dev/null | head -1)"
[ -n "$gfx" ] || { echo "Build the firmware first: pnpm watchy-build" >&2; exit 1; }
mkdir -p build
"${CXX:-c++}" -std=c++17 -w -DARDUINO=10819 -DPROGMEM= -Itest/host -I"$gfx" \
  -Ilib/HorizonTime/src -Ilib/Face/src "$gfx/Adafruit_GFX.cpp" \
  lib/HorizonTime/src/*.cpp lib/Face/src/Face.cpp test/preview.cpp -o build/preview
draw() { local name="$1"; shift; build/preview "$@" >"build/preview-$name.pbm"; echo "build/preview-$name.pbm"; }
# Lyon on 15 January 2026, in its own time.
draw pastrise 1768474800000 45.76 4.84 12 0
draw tilset 1768485600000 45.76 4.84 15 0
draw pastset 1768507200000 45.76 4.84 21 0
draw tilrise 1768532400000 45.76 4.84 4 0
# Tromsø a week before its polar night, and in it.
draw widest 1763675400000 69.65 18.96 22 50
draw no-reading 1766304000000 69.65 18.96 9 0
