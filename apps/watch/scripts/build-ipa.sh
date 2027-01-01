#!/usr/bin/env bash
#
# Archive the watch app for App Store Connect and export an .ipa, or upload
# it. apps/ios/scripts/build-ipa.sh, for the watch: what's archived is the
# `HorizonTime` scheme, the iOS stub that carries the watch app and its
# complications to the App Store, for any iOS device.
#
# Signing is Xcode "automatic" against DEVELOPMENT_TEAM in project.yml.
# `-allowProvisioningUpdates` lets xcodebuild use the Apple account signed in to
# Xcode (Xcode -> Settings -> Accounts) to register the bundle IDs and fetch a
# cloud-managed distribution certificate and App Store profiles on the fly.
#
# The .xcodeproj is generated and ignored, so every run regenerates it from
# project.yml first.
#
# Output: build/horizon-time-watch-<version>-<build>.ipa, which Transporter
# can upload, or with UPLOAD=1 the archive goes straight to App Store Connect.
#
# Usage (from anywhere):
#   apps/watch/scripts/build-ipa.sh
#   UPLOAD=1 apps/watch/scripts/build-ipa.sh
#   pnpm watch-upload                         the second, from the root
#
# Env:
#   BUILD_NUMBER  CFBundleVersion (default: YYYYMMDD.HHMM, always increasing).
#                 App Store Connect rejects a build number it has already seen.
#                 The version itself is MARKETING_VERSION in project.yml.
#   UPLOAD=1      also upload the archive to App Store Connect with the Xcode
#                 account. The app record for com.ordinaryshapes.horizontime
#                 must already exist.

set -euo pipefail

cd "$(dirname "$0")/.."

PROJECT="HorizonTimeWatch.xcodeproj"
SCHEME="HorizonTime"
BUILD_DIR="build"
ARCHIVE="$BUILD_DIR/$SCHEME.xcarchive"
# Strip the leading zero from HHMM so each dot-separated part is a plain integer.
BUILD_NUMBER="${BUILD_NUMBER:-$(date +%Y%m%d).$((10#$(date +%H%M)))}"
UPLOAD="${UPLOAD:-0}"

fail() {
  echo "error: $*" >&2
  exit 1
}

command -v xcodebuild >/dev/null || fail "xcodebuild not found — install Xcode"
command -v xcodegen >/dev/null || fail "xcodegen not found — brew install xcodegen"
xcodebuild -checkFirstLaunchStatus ||
  fail "Xcode setup incomplete. Run: sudo xcodebuild -license accept && sudo xcodebuild -runFirstLaunch"

# The oldest SDKs an upload may be built with, as the iOS app's script has
# them: the newest OS's, for the watch app and for the stub that carries it.
MIN_SDK_MAJOR=27
for sdk in watchos iphoneos; do
  SDK_VERSION="$(xcrun --sdk "$sdk" --show-sdk-version)" ||
    fail "no $sdk SDK found in $(xcode-select -p)"
  ((${SDK_VERSION%%.*} >= MIN_SDK_MAJOR)) ||
    fail "$(xcode-select -p) has the $sdk $SDK_VERSION SDK; select Xcode $MIN_SDK_MAJOR or later (xcode-select -s, or DEVELOPER_DIR)"
  echo "==> $sdk $SDK_VERSION SDK"
done

echo "==> generating $PROJECT from project.yml"
xcodegen --quiet

# The Release settings the archive will use, so the team and version come from
# project.yml rather than being repeated here.
build_setting() {
  xcodebuild -project "$PROJECT" -scheme "$SCHEME" -configuration Release \
    -showBuildSettings 2>/dev/null |
    awk -v key="$1" '$1 == key && $2 == "=" { print $3; exit }'
}
TEAM_ID="$(build_setting DEVELOPMENT_TEAM)"
VERSION="$(build_setting MARKETING_VERSION)"
[[ -n "$TEAM_ID" ]] || fail "DEVELOPMENT_TEAM is not set in project.yml"
[[ -n "$VERSION" ]] || fail "MARKETING_VERSION is not set in project.yml"

echo "==> version $VERSION, build $BUILD_NUMBER, team $TEAM_ID"

rm -rf "$ARCHIVE" "$BUILD_DIR/export" "$BUILD_DIR/upload"
mkdir -p "$BUILD_DIR"

echo "==> archiving $SCHEME (Release) — full log: $BUILD_DIR/archive.log"
# The archive log is long and the real error sits far above the closing
# "ARCHIVE FAILED", so keep it in a file and surface just the errors. Every
# target's generated Info.plist takes CFBundleVersion from
# CURRENT_PROJECT_VERSION, and the stub, app and complications must agree.
if ! xcodebuild \
  -project "$PROJECT" \
  -scheme "$SCHEME" \
  -configuration Release \
  -destination "generic/platform=iOS" \
  -archivePath "$ARCHIVE" \
  -allowProvisioningUpdates \
  CURRENT_PROJECT_VERSION="$BUILD_NUMBER" \
  archive >"$BUILD_DIR/archive.log" 2>&1; then
  grep -nE "error:|^❌" "$BUILD_DIR/archive.log" | head -n 40 >&2 || true
  fail "archive failed — see $BUILD_DIR/archive.log"
fi

# destination=export writes the .ipa locally; destination=upload sends the
# archive straight to App Store Connect instead.
write_export_options() {
  cat >"$BUILD_DIR/ExportOptions-$1.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key>
  <string>app-store-connect</string>
  <key>destination</key>
  <string>$1</string>
  <key>teamID</key>
  <string>$TEAM_ID</string>
  <key>signingStyle</key>
  <string>automatic</string>
  <key>uploadSymbols</key>
  <true/>
  <key>manageAppVersionAndBuildNumber</key>
  <false/>
</dict>
</plist>
PLIST
}

echo "==> exporting .ipa"
write_export_options export
xcodebuild -exportArchive \
  -archivePath "$ARCHIVE" \
  -exportPath "$BUILD_DIR/export" \
  -exportOptionsPlist "$BUILD_DIR/ExportOptions-export.plist" \
  -allowProvisioningUpdates

IPA="$BUILD_DIR/horizon-time-watch-$VERSION-$BUILD_NUMBER.ipa"
mv "$(ls "$BUILD_DIR"/export/*.ipa | head -n1)" "$IPA"
echo "==> built $(pwd)/$IPA"

if [[ "$UPLOAD" == "1" ]]; then
  echo "==> uploading to App Store Connect"
  write_export_options upload
  xcodebuild -exportArchive \
    -archivePath "$ARCHIVE" \
    -exportPath "$BUILD_DIR/upload" \
    -exportOptionsPlist "$BUILD_DIR/ExportOptions-upload.plist" \
    -allowProvisioningUpdates
  echo "==> uploaded. Processing takes a few minutes; watch App Store Connect -> TestFlight."
fi
