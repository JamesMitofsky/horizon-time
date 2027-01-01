#!/usr/bin/env bash
# Runs the tilset alerts on this computer. Needs a C++17 compiler (`CXX`, or
# `c++`), not the ESP32 toolchain.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build
"${CXX:-c++}" -std=c++17 -O1 -ffp-contract=off -Wall -Wextra -Werror \
  -Ilib/HorizonTime/src -Ilib/TilsetAlert/src \
  lib/HorizonTime/src/*.cpp lib/TilsetAlert/src/*.cpp test/alert.cpp -o build/check-alert
build/check-alert
