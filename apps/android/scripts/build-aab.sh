#!/usr/bin/env bash
#
# Build a signed release Android App Bundle (.aab) for Google Play Console,
# and optionally upload it via apps/android/scripts/upload-play.sh.
#
# Signing reads apps/android/keystore.properties (gitignored) or the env vars
# ANDROID_KEYSTORE_PATH, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, and
# ANDROID_KEY_PASSWORD.
#
# Output: apps/android/release/horizon-calendar-<versionName>-<versionCode>.aab
#
# Usage (from anywhere):
#   apps/android/scripts/build-aab.sh
#   VERSION_CODE=2 VERSION_NAME=1.0.1 apps/android/scripts/build-aab.sh
#   UPLOAD=1 TRACK=internal apps/android/scripts/build-aab.sh

set -euo pipefail

cd "$(dirname "$0")/.."
ANDROID_DIR="$(pwd -P)"
RELEASE_DIR="$ANDROID_DIR/release"
UPLOAD="${UPLOAD:-0}"
TRACK="${TRACK:-internal}"

fail() {
  echo "error: $*" >&2
  exit 1
}

if [[ ! -f "$ANDROID_DIR/keystore.properties" ]]; then
  if [[ -z "${ANDROID_KEYSTORE_PATH:-}" || -z "${ANDROID_KEYSTORE_PASSWORD:-}" || -z "${ANDROID_KEY_ALIAS:-}" || -z "${ANDROID_KEY_PASSWORD:-}" ]]; then
    fail "release signing not configured: create apps/android/keystore.properties or set ANDROID_KEYSTORE_* env vars"
  fi
fi

GRADLE_PROPS=()
if [[ -n "${VERSION_CODE:-}" ]]; then
  GRADLE_PROPS+=("-PversionCode=$VERSION_CODE")
fi
if [[ -n "${VERSION_NAME:-}" ]]; then
  GRADLE_PROPS+=("-PversionName=$VERSION_NAME")
fi

echo "==> running HorizonTimeKit unit tests"
./gradlew :horizontimekit:test --no-daemon

echo "==> building signed release bundle (:app:bundleRelease)"
./gradlew :app:bundleRelease --no-daemon ${GRADLE_PROPS[@]+"${GRADLE_PROPS[@]}"}

RAW_AAB="$ANDROID_DIR/app/build/outputs/bundle/release/app-release.aab"
[[ -f "$RAW_AAB" ]] || fail "bundle not found at $RAW_AAB"

echo "==> verifying bundle signature"
jarsigner -verify "$RAW_AAB" >/dev/null || fail "bundle signature verification failed — check keystore.properties"

MANIFEST="$ANDROID_DIR/app/build/intermediates/merged_manifests/release/processReleaseManifest/AndroidManifest.xml"
RESOLVED_CODE="${VERSION_CODE:-$(grep -oE 'android:versionCode="[0-9]+"' "$MANIFEST" | head -n1 | tr -dc '0-9')}"
RESOLVED_NAME="${VERSION_NAME:-$(grep -oE 'android:versionName="[^"]+"' "$MANIFEST" | head -n1 | sed -E 's/.*"([^"]+)".*/\1/')}"

mkdir -p "$RELEASE_DIR"
OUT_AAB="$RELEASE_DIR/horizon-calendar-${RESOLVED_NAME}-${RESOLVED_CODE}.aab"
cp "$RAW_AAB" "$OUT_AAB"

# Also copy the R8 mapping file beside the .aab so crash stack traces can be
# deobfuscated in Google Play Console if ever needed.
MAPPING="$ANDROID_DIR/app/build/outputs/mapping/release/mapping.txt"
if [[ -f "$MAPPING" ]]; then
  cp "$MAPPING" "$RELEASE_DIR/horizon-calendar-${RESOLVED_NAME}-${RESOLVED_CODE}-mapping.txt"
fi

echo "==> built $OUT_AAB ($(du -h "$OUT_AAB" | awk '{print $1}'))"

if [[ "$UPLOAD" == "1" ]]; then
  echo "==> uploading to Google Play Console (track: $TRACK)"
  exec "$ANDROID_DIR/scripts/upload-play.sh" --aab "$OUT_AAB" --track "$TRACK"
fi
