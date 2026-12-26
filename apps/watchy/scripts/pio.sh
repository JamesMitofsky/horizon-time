#!/usr/bin/env bash
# PlatformIO at the version this app is built with, through uv, so nothing is
# installed globally but its toolchains, in ~/.platformio.
set -euo pipefail
cd "$(dirname "$0")/.."
command -v uv >/dev/null || { echo "Needs uv: https://docs.astral.sh/uv/" >&2; exit 1; }
exec uv tool run --from platformio==6.2.0 pio "$@"
