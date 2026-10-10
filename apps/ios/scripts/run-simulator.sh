#!/usr/bin/env bash
#
# Build this checkout's app and run it on a simulator, replacing whatever
# copy was running there.
#
# Every run is the same, so there's never a question of what's live:
#   1. regenerate HorizonCalendar.xcodeproj from this checkout's project.yml
#   2. build the whole app with xcodebuild, into this checkout's build/
#   3. quit the app on the simulator if it's running
#   4. install the new build over it and launch it
# Nothing goes through Xcode's window or its previews, so it doesn't matter
# which project Xcode has open, or whether it's open at all. The app keeps
# its data and permissions between runs; --reset wipes them.
#
# The simulator is the one named in SIMULATOR, or else an iPhone that's
# already booted, or else the first iPhone on the newest iOS installed.
#
# Usage (from anywhere):
#   apps/ios/scripts/run-simulator.sh            build, then relaunch
#   apps/ios/scripts/run-simulator.sh --clean    build from nothing first
#   apps/ios/scripts/run-simulator.sh --reset    uninstall first: fresh data
#                                                and permission prompts
#   SIMULATOR="iPhone 17e" apps/ios/scripts/run-simulator.sh
#   pnpm ios [--clean] [--reset]                 the same, from the root

set -euo pipefail

cd "$(dirname "$0")/.."
# With symlinks resolved, so the path printed is the real checkout.
IOS_DIR="$(pwd -P)"

SCHEME="HorizonCalendar"
# PRODUCT_BUNDLE_IDENTIFIER and PRODUCT_NAME in project.yml.
BUNDLE_ID="com.ordinaryshapes.horizoncalendar"
PRODUCT_NAME="HorizonCalendar"
# Apart from build/DerivedData, which scripts/build-ipa.sh archives into.
DERIVED_DATA="$IOS_DIR/build/simulator"
APP_PATH="$DERIVED_DATA/Build/Products/Debug-iphonesimulator/$PRODUCT_NAME.app"
SIMULATOR="${SIMULATOR:-}"
CLEAN=0
RESET=0

fail() {
  echo "error: $*" >&2
  exit 1
}

for arg in "$@"; do
  case "$arg" in
    --clean) CLEAN=1 ;;
    --reset) RESET=1 ;;
    *) fail "unknown option: $arg (expected --clean or --reset)" ;;
  esac
done

command -v xcodebuild >/dev/null || fail "xcodebuild not found — install Xcode"
command -v xcodegen >/dev/null || fail "xcodegen not found — brew install xcodegen"
command -v node >/dev/null || fail "node not found — it reads the simulator list"

# What's about to run, so it can be checked against what's on screen.
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
COMMIT="$(git rev-parse --short HEAD)"
if [[ -n "$(git status --porcelain -- .)" ]]; then COMMIT="$COMMIT + uncommitted changes"; fi

# simctl's JSON lists devices under each runtime's identifier, e.g.
# com.apple.CoreSimulator.SimRuntime.iOS-26-0, which sorts by version once
# its numbers are compared as numbers.
UDID="$(xcrun simctl list devices available --json | node -e '
  const name = process.argv[1];
  const { devices } = JSON.parse(require("fs").readFileSync(0, "utf8"));
  const version = (runtime) => (runtime.match(/iOS-([\d-]+)$/)?.[1] ?? "").split("-").map(Number);
  const newerFirst = (a, b) => {
    const [x, y] = [version(a), version(b)];
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      if ((y[i] ?? 0) !== (x[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
    }
    return 0;
  };
  const iOS = Object.keys(devices).filter((runtime) => /SimRuntime\.iOS-/.test(runtime)).sort(newerFirst);
  const all = iOS.flatMap((runtime) => devices[runtime]);
  const pick = name
    ? all.find((device) => device.name === name)
    : all.find((device) => device.state === "Booted" && device.name.includes("iPhone")) ??
      all.find((device) => device.name.includes("iPhone"));
  if (pick) console.log(pick.udid);
' "$SIMULATOR")"
if [[ -z "$UDID" ]]; then
  if [[ -n "$SIMULATOR" ]]; then fail "no available simulator named \"$SIMULATOR\""; fi
  fail "no iPhone simulator installed — add one under Xcode → Window → Devices and Simulators"
fi
DEVICE_NAME="$(xcrun simctl list devices | grep -F "$UDID" | sed -E 's/^ *(.*) \([0-9A-F-]{36}\).*/\1/')"

echo "==> $IOS_DIR"
echo "    branch $BRANCH at $COMMIT"
echo "    on $DEVICE_NAME"

echo "==> generating HorizonCalendar.xcodeproj from project.yml"
xcodegen --quiet

if [[ "$CLEAN" == "1" ]]; then
  echo "==> clearing the previous build"
  rm -rf "$DERIVED_DATA"
fi

# Boots the simulator if it isn't already, and waits until it's ready.
echo "==> starting the simulator"
xcrun simctl bootstatus "$UDID" -b >/dev/null
# To watch it: Device Hub from Xcode 27 on, Simulator before, from inside
# the Xcode in use. Opened by path, since Launch Services doesn't always
# know either by name; the simulator's already booted, so it shows there.
XCODE_CONTENTS="$(dirname "$(xcode-select -p)")"
VIEWER=""
for candidate in \
  "$XCODE_CONTENTS/Applications/DeviceHub.app" \
  "$XCODE_CONTENTS/Developer/Applications/Simulator.app"; do
  if [[ -d "$candidate" ]]; then VIEWER="$candidate" && break; fi
done
[[ -n "$VIEWER" ]] || fail "neither Device Hub nor Simulator is in $XCODE_CONTENTS"
if [[ "$VIEWER" == *Simulator.app ]]; then
  open "$VIEWER" --args -CurrentDeviceUDID "$UDID"
else
  open "$VIEWER"
fi

echo "==> building"
xcodebuild \
  -project HorizonCalendar.xcodeproj \
  -scheme "$SCHEME" \
  -configuration Debug \
  -destination "id=$UDID" \
  -derivedDataPath "$DERIVED_DATA" \
  -quiet \
  build
[[ -d "$APP_PATH" ]] || fail "the build finished but $APP_PATH isn't there"

echo "==> replacing the running app"
# Fails harmlessly when the app isn't running or isn't installed.
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
if [[ "$RESET" == "1" ]]; then
  xcrun simctl uninstall "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true
fi
xcrun simctl install "$UDID" "$APP_PATH"
xcrun simctl launch "$UDID" "$BUNDLE_ID" >/dev/null

echo "==> running $BRANCH at $COMMIT on $DEVICE_NAME"
