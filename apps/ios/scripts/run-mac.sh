#!/usr/bin/env bash
#
# Build this checkout's app for the Mac and run it, replacing whatever copy
# was running.
#
# The Mac's counterpart to run-simulator.sh, and the same every run:
#   1. regenerate HorizonCalendar.xcodeproj from this checkout's project.yml
#   2. build the whole app for the Mac with xcodebuild, into this checkout's
#      build/
#   3. quit the app if it's running, wherever that copy came from
#   4. open the new build
# Nothing goes through Xcode's window, so it doesn't matter which project
# Xcode has open, or whether it's open at all.
#
# A Mac build runs signed, since the sandbox and the App Group need a
# provisioning profile: it signs for development with the team in
# project.yml, and -allowProvisioningUpdates lets xcodebuild register this
# Mac and fetch the profile with the account signed in to Xcode (Xcode ->
# Settings -> Accounts). The app keeps its data and permissions between runs.
#
# Usage (from anywhere):
#   apps/ios/scripts/run-mac.sh            build, then relaunch
#   apps/ios/scripts/run-mac.sh --clean    build from nothing first
#   pnpm mac [--clean]                     the same, from the root

set -euo pipefail

cd "$(dirname "$0")/.."
# With symlinks resolved, so the path printed is the real checkout.
IOS_DIR="$(pwd -P)"

SCHEME="HorizonCalendar"
# PRODUCT_BUNDLE_IDENTIFIER and the Mac's PRODUCT_NAME in project.yml.
BUNDLE_ID="com.ordinaryshapes.horizoncalendar"
PRODUCT_NAME="Horizon Time & Calendar"
# Apart from build/simulator and build/DerivedData, which the other scripts
# use.
DERIVED_DATA="$IOS_DIR/build/mac"
APP_PATH="$DERIVED_DATA/Build/Products/Debug/$PRODUCT_NAME.app"
CLEAN=0

fail() {
  echo "error: $*" >&2
  exit 1
}

for arg in "$@"; do
  case "$arg" in
    --clean) CLEAN=1 ;;
    *) fail "unknown option: $arg (expected --clean)" ;;
  esac
done

command -v xcodebuild >/dev/null || fail "xcodebuild not found — install Xcode"
command -v xcodegen >/dev/null || fail "xcodegen not found — brew install xcodegen"

# What's about to run, so it can be checked against what's on screen.
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
COMMIT="$(git rev-parse --short HEAD)"
if [[ -n "$(git status --porcelain -- .)" ]]; then COMMIT="$COMMIT + uncommitted changes"; fi

echo "==> $IOS_DIR"
echo "    branch $BRANCH at $COMMIT"
echo "    on this Mac"

echo "==> generating HorizonCalendar.xcodeproj from project.yml"
xcodegen --quiet

if [[ "$CLEAN" == "1" ]]; then
  echo "==> clearing the previous build"
  rm -rf "$DERIVED_DATA"
fi

echo "==> building"
xcodebuild \
  -project HorizonCalendar.xcodeproj \
  -scheme "$SCHEME" \
  -configuration Debug \
  -destination "platform=macOS" \
  -derivedDataPath "$DERIVED_DATA" \
  -allowProvisioningUpdates \
  -quiet \
  build
[[ -d "$APP_PATH" ]] || fail "the build finished but $APP_PATH isn't there"

# Any copy of the app, wherever it was opened from, found by its executable's
# path: the process name alone is cut short at 16 characters. Ended with a
# signal rather than asked to quit, which would need Automation permission.
PROCESS="$PRODUCT_NAME.app/Contents/MacOS/$PRODUCT_NAME"

echo "==> replacing the running app"
if pgrep -f "$PROCESS" >/dev/null; then
  pkill -f "$PROCESS"
  # Until it's gone, so `open` starts the new build rather than bringing the
  # old one forward.
  for _ in {1..50}; do
    pgrep -f "$PROCESS" >/dev/null || break
    sleep 0.1
  done
  if pgrep -f "$PROCESS" >/dev/null; then fail "the running copy didn't quit"; fi
fi
open "$APP_PATH"

echo "==> running $BRANCH at $COMMIT on this Mac"
