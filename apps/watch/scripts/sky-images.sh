#!/usr/bin/env bash
#
# Writes the site's sky images into the target's bundle as PNG: a build
# phase of both watch targets (project.yml).
#
# watchOS's ImageIO opens WebP files but can't decode them, so the site's
# images, which iOS reads as they are, come out as nothing on the watch.
# macOS's ImageIO can, so the build converts them here, and the site's files
# stay the only copy: change one there and the watch follows on its next
# build.
#
# The clouds are scaled down on the way: the site draws them across a whole
# screen, the watch at most 28% of one about 420 pixels wide, so 480 pixels
# leaves room to spare at a fraction of the size. The paper's grain is tiled
# at one pixel to a point, so it's converted as it is.

set -euo pipefail

SKY="$SRCROOT/../web/src/assets/sky"
OUT="$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH"
mkdir -p "$OUT"

for cloud in cloud-1 cloud-3; do
  sips --resampleHeightWidthMax 480 -s format png "$SKY/$cloud.webp" --out "$OUT/$cloud.png" >/dev/null
done
sips -s format png "$SKY/paper-noise.webp" --out "$OUT/paper-noise.png" >/dev/null
