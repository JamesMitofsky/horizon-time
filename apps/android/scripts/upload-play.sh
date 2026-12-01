#!/usr/bin/env bash
#
# Upload an Android App Bundle (.aab) and/or Play Store listing metadata
# (marketing/play-store/metadata/) to Google Play Console using fastlane supply.
#
# Prerequisites:
#   1. The app com.ordinaryshapes.horizoncalendar must already exist in Play
#      Console (Google Play does not allow creating a brand-new app via API).
#   2. A Google Cloud service account JSON key linked to your Play Console
#      account with Release Manager permissions, placed at one of:
#        - $GOOGLE_PLAY_JSON_KEY
#        - apps/android/play-service-account.json  (gitignored)
#        - ~/.config/google-play-service-account.json
#
# Usage:
#   apps/android/scripts/upload-play.sh --aab apps/android/release/horizon-calendar-1.0-1.aab --track internal
#   apps/android/scripts/upload-play.sh --metadata-only
#   apps/android/scripts/upload-play.sh --dry-run

set -euo pipefail

cd "$(dirname "$0")/../../.."
ROOT="$(pwd -P)"
ANDROID_DIR="$ROOT/apps/android"
METADATA_DIR="$ROOT/marketing/play-store/metadata"
PKG="com.ordinaryshapes.horizoncalendar"

AAB=""
TRACK="${TRACK:-internal}"
METADATA_ONLY=0
AAB_ONLY=0
DRY_RUN=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --aab)
      AAB="$2"
      shift 2
      ;;
    --track)
      TRACK="$2"
      shift 2
      ;;
    --metadata-only)
      METADATA_ONLY=1
      shift
      ;;
    --aab-only)
      AAB_ONLY=1
      shift
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    *)
      echo "unknown argument: $1" >&2
      exit 2
      ;;
  esac
done

fail() {
  echo "error: $*" >&2
  exit 1
}

command -v fastlane >/dev/null || fail "fastlane not found — install with: gem install fastlane"

JSON_KEY="${GOOGLE_PLAY_JSON_KEY:-}"
if [[ -z "$JSON_KEY" ]]; then
  for candidate in \
    "$ANDROID_DIR/play-service-account.json" \
    "$HOME/.config/google-play-service-account.json"; do
    if [[ -f "$candidate" ]]; then
      JSON_KEY="$candidate"
      break
    fi
  done
fi
[[ -n "$JSON_KEY" && -f "$JSON_KEY" ]] ||
  fail "Google Play service account JSON key not found. Set GOOGLE_PLAY_JSON_KEY or save it to apps/android/play-service-account.json (see marketing/play-store/README.md)."

if [[ "$METADATA_ONLY" == "0" && -z "$AAB" ]]; then
  AAB="$(ls -t "$ANDROID_DIR"/release/*.aab 2>/dev/null | head -n1 || true)"
  if [[ -z "$AAB" ]]; then
    RAW="$ANDROID_DIR/app/build/outputs/bundle/release/app-release.aab"
    [[ -f "$RAW" ]] && AAB="$RAW"
  fi
  [[ -n "$AAB" ]] || fail "no .aab found — run pnpm android-bundle first, or pass --aab <path> / --metadata-only"
fi

ARGS=(
  supply
  --package_name "$PKG"
  --json_key "$JSON_KEY"
  --track "$TRACK"
  --release_status draft
)

if [[ "$DRY_RUN" == "1" ]]; then
  ARGS+=(--validate_only true)
fi

if [[ "$METADATA_ONLY" == "1" ]]; then
  ARGS+=(
    --metadata_path "$METADATA_DIR"
    --skip_upload_apk true
    --skip_upload_aab true
  )
elif [[ "$AAB_ONLY" == "1" ]]; then
  ARGS+=(
    --aab "$AAB"
    --skip_upload_apk true
    --skip_upload_metadata true
    --skip_upload_images true
    --skip_upload_screenshots true
  )
else
  ARGS+=(
    --aab "$AAB"
    --metadata_path "$METADATA_DIR"
    --skip_upload_apk true
  )
fi

# Include R8 mapping file if one sits next to the .aab.
if [[ -n "$AAB" && "$METADATA_ONLY" == "0" ]]; then
  MAPPING="${AAB%.aab}-mapping.txt"
  if [[ -f "$MAPPING" ]]; then
    ARGS+=(--mapping "$MAPPING")
  fi
fi

echo "==> running: fastlane ${ARGS[*]}"
exec fastlane "${ARGS[@]}"
