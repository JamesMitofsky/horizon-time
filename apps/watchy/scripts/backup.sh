#!/usr/bin/env bash
# Copies everything in a connected watch's flash to backup/, only reading it.
# Keep the copy private: it can hold the watch's Wi-Fi password.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/port.sh
umask 077
mkdir -p backup
file="backup/watchy-$(date +%Y%m%d-%H%M%S).bin"
trap 'rm -f "$file.part"' EXIT
esptool --port "$port" --baud 460800 read-flash 0 ALL "$file.part"
esptool --port "$port" --baud 460800 verify-flash 0 "$file.part"
mv "$file.part" "$file"
echo "Saved $file. To put it back:"
echo "  uv tool run --from esptool==5.7.0 esptool --port $port write-flash 0 apps/watchy/$file"
