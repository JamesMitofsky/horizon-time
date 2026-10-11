#!/usr/bin/env bash
#
# Build this checkout's app and run it on a personal iPhone or iPad, by
# cable or over the network, replacing whatever copy was on it.
#
# The device counterpart of run-simulator.sh, and every run is the same:
#   1. regenerate HorizonCalendar.xcodeproj from this checkout's project.yml
#   2. build the whole app with xcodebuild, signed with the team in
#      project.yml, into this checkout's build/
#   3. install it over the copy on the device, which keeps its data, and
#      launch it, quitting the one that was running
# A device over the network has to be paired for it in Xcode's Device Hub
# (or Devices and Simulators), unlocked, and on the same network as the Mac.
#
# The device is the one named in DEVICE (its name or UDID), or else the one
# iPhone that's connected.
#
# Usage (from anywhere):
#   apps/ios/scripts/run-device.sh            build, then install and launch
#   apps/ios/scripts/run-device.sh --clean    build from nothing first
#   DEVICE="My iPad" apps/ios/scripts/run-device.sh
#   pnpm ios-perso-device [--clean]           the same, from the root

set -euo pipefail

cd "$(dirname "$0")/.."
# With symlinks resolved, so the path printed is the real checkout.
IOS_DIR="$(pwd -P)"

SCHEME="HorizonCalendar"
# PRODUCT_BUNDLE_IDENTIFIER and PRODUCT_NAME in project.yml.
BUNDLE_ID="com.ordinaryshapes.horizoncalendar"
PRODUCT_NAME="HorizonCalendar"
# Apart from the simulator's and the archive's builds.
DERIVED_DATA="$IOS_DIR/build/device"
APP_PATH="$DERIVED_DATA/Build/Products/Debug-iphoneos/$PRODUCT_NAME.app"
DEVICE="${DEVICE:-}"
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
command -v node >/dev/null || fail "node not found — it reads the device list"

# What's about to run, so it can be checked against what's on screen.
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
COMMIT="$(git rev-parse --short HEAD)"
if [[ -n "$(git status --porcelain -- .)" ]]; then COMMIT="$COMMIT + uncommitted changes"; fi

# devicectl lists simulators too, and paired devices that are out of reach,
# so only real devices with a connection count. Its JSON goes to a file.
DEVICES_JSON="$(mktemp)"
trap 'rm -f "$DEVICES_JSON"' EXIT
xcrun devicectl list devices --quiet --json-output "$DEVICES_JSON" >/dev/null
# Prints the device's UDID and then its name, one per line.
PICKED="$(node -e '
  const [file, wanted] = process.argv.slice(1);
  const { result } = JSON.parse(require("fs").readFileSync(file, "utf8"));
  const reachable = result.devices.filter(
    (device) =>
      device.hardwareProperties?.reality === "physical" &&
      device.connectionProperties?.tunnelState === "connected",
  );
  const iPhones = reachable.filter((device) => device.hardwareProperties?.deviceType === "iPhone");
  const pick = wanted
    ? reachable.find(
        (device) => device.deviceProperties?.name === wanted || device.hardwareProperties?.udid === wanted,
      )
    : iPhones.length === 1
      ? iPhones[0]
      : undefined;
  if (pick) {
    console.log(pick.hardwareProperties.udid);
    console.log(pick.deviceProperties.name);
  } else if (!wanted && iPhones.length > 1) {
    console.error("more than one iPhone is connected — name one in DEVICE:");
    for (const device of iPhones) console.error(`  ${device.deviceProperties.name}  ${device.hardwareProperties.udid}`);
  }
' "$DEVICES_JSON" "$DEVICE")"
UDID="$(sed -n 1p <<<"$PICKED")"
DEVICE_NAME="$(sed -n 2p <<<"$PICKED")"
if [[ -z "$UDID" ]]; then
  if [[ -n "$DEVICE" ]]; then fail "no connected device named \"$DEVICE\""; fi
  fail "no single connected iPhone — unlock it, check it's on this Mac's network or cable, and that it shows as connected in Device Hub"
fi

echo "==> $IOS_DIR"
echo "    branch $BRANCH at $COMMIT"
echo "    on $DEVICE_NAME"

echo "==> generating HorizonCalendar.xcodeproj from project.yml"
xcodegen --quiet

if [[ "$CLEAN" == "1" ]]; then
  echo "==> clearing the previous build"
  rm -rf "$DERIVED_DATA"
fi

echo "==> building"
# -allowProvisioningUpdates lets Xcode make or renew the development
# profiles automatic signing needs for this device.
# -quiet keeps the log to warnings and errors, but a step that only warns
# is reported as "error: the following command failed with exit code 0 but
# produced no further output": the build still passed, and the warning
# printed with it is what to fix.
xcodebuild \
  -project HorizonCalendar.xcodeproj \
  -scheme "$SCHEME" \
  -configuration Debug \
  -destination "id=$UDID" \
  -derivedDataPath "$DERIVED_DATA" \
  -allowProvisioningUpdates \
  -quiet \
  build
[[ -d "$APP_PATH" ]] || fail "the build finished but $APP_PATH isn't there"

echo "==> installing over the copy on the device"
xcrun devicectl device install app --quiet --device "$UDID" "$APP_PATH" >/dev/null
xcrun devicectl device process launch --quiet --terminate-existing --device "$UDID" "$BUNDLE_ID" >/dev/null

echo "==> running $BRANCH at $COMMIT on $DEVICE_NAME"
