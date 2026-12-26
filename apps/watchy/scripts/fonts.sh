#!/usr/bin/env bash
# Draws the face's lettering, Alegreya Sans Bold, into lib/Face/src/fonts/ with
# Adafruit GFX's own converter. Only needed to change a size: what it writes is
# committed. Needs uv, FreeType, pkg-config, and the libraries a build downloads.
set -euo pipefail
cd "$(dirname "$0")/.."
source_url=https://raw.githubusercontent.com/google/fonts/414832ad3de91ca90fbea0d6cbf4aafa2ecc7804/ofl/alegreyasans/AlegreyaSans-Bold.ttf
sha256=a3055a1893759bdbd7504bb22abc583769e7974c49353176eac0b03792c9fb8e
converter="$(find .pio/libdeps -path '*Adafruit GFX Library*/fontconvert/fontconvert.c' 2>/dev/null | head -1)"
[ -n "$converter" ] || { echo "Build the firmware first: pnpm watchy-build" >&2; exit 1; }
mkdir -p build/lining
curl -sfL "$source_url" -o build/AlegreyaSans-Bold.ttf
echo "$sha256  build/AlegreyaSans-Bold.ttf" | shasum -a 256 -c - >/dev/null
uv run --no-project --with fonttools==4.60.1 python scripts/lining_digits.py \
  build/AlegreyaSans-Bold.ttf build/lining/AlegreyaSans-Bold.ttf
# shellcheck disable=SC2046
"${CC:-cc}" "$converter" $(pkg-config --cflags --libs freetype2) -o build/fontconvert
# Size in points, and the first and last characters: digits and a colon for
# the reading, and space to Z for the rest.
draw() { build/fontconvert build/lining/AlegreyaSans-Bold.ttf "$@" >"lib/Face/src/fonts/AlegreyaSans_Bold${1}pt7b.h"; }
draw 24 48 58
draw 14 65 90
draw 10 32 90
