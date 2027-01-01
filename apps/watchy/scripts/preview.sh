#!/usr/bin/env bash
# Draws the face on this computer, with no watch: build/preview-*.pbm, one for
# each quarter of a sun cycle, a long day, a sunset close by, the widest reading,
# and a day with no crossings.
# Needs the libraries a firmware build downloads.
set -euo pipefail
cd "$(dirname "$0")/.."
gfx="$(find .pio/libdeps -maxdepth 2 -type d -name 'Adafruit GFX Library*' 2>/dev/null | head -1)"
[ -n "$gfx" ] || { echo "Build the firmware first: pnpm watchy-build" >&2; exit 1; }
mkdir -p build
"${CXX:-c++}" -std=c++17 -w -DARDUINO=10819 -DPROGMEM= -Itest/host -I"$gfx" \
  -Ilib/HorizonTime/src -Ilib/Face/src "$gfx/Adafruit_GFX.cpp" \
  lib/HorizonTime/src/*.cpp lib/Face/src/Face.cpp test/preview.cpp -o build/preview
draw() {
  local name="$1" zone="$2"
  shift 2
  TZ="$zone" build/preview "$@" >"build/preview-$name.pbm"
  echo "build/preview-$name.pbm"
}
# Lyon on 15 January 2026.
draw pastrise Europe/Paris 1768474800000 45.76 4.84
draw tilset Europe/Paris 1768485600000 45.76 4.84
draw pastset Europe/Paris 1768507200000 45.76 4.84
draw tilrise Europe/Paris 1768532400000 45.76 4.84
# Its longest day, and ten minutes before that day's sunset.
draw summer Europe/Paris 1782046800000 45.76 4.84
draw sunset Europe/Paris 1782069600000 45.76 4.84
# Tromsø a week before its polar night, and in it.
draw widest Europe/Oslo 1763675400000 69.65 18.96
draw no-reading Europe/Oslo 1766304000000 69.65 18.96
