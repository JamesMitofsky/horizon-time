#!/usr/bin/env bash
#
# Capture Google Play Store phone screenshots of Horizon Time & Calendar into
# marketing/play-store/metadata/en-US/images/phoneScreenshots/.
#
# Uses the Debug-only DemoMode (Tuesday 12 May 2026 in San Francisco, identical
# to marketing/app-store/capture.sh), never anyone's real calendars or place.
#
# Usage, from the repository root:
#   pnpm playstore:capture
#   bash marketing/play-store/capture.sh
#
# Env:
#   AVD   Android Virtual Device name to boot if no device is attached
#         (default: Pixel_API37_ARM64).

set -euo pipefail

cd "$(dirname "$0")/../.."
ROOT="$(pwd -P)"
ANDROID_DIR="$ROOT/apps/android"
OUT="$ROOT/marketing/play-store/metadata/en-US/images/phoneScreenshots"
APK="$ANDROID_DIR/app/build/outputs/apk/debug/app-debug.apk"
PKG="com.ordinaryshapes.horizoncalendar"
ACTIVITY="$PKG/.MainActivity"
AVD="${AVD:-Pixel_API37_ARM64}"
SDK_DIR="${ANDROID_HOME:-$HOME/Android}"
ADB="${ADB:-$SDK_DIR/platform-tools/adb}"
EMULATOR="${EMULATOR:-$SDK_DIR/emulator/emulator}"

fail() {
  echo "error: $*" >&2
  exit 1
}

[[ -x "$ADB" ]] || ADB="$(command -v adb || true)"
[[ -n "$ADB" ]] || fail "adb not found — install Android SDK platform-tools"

echo "==> building debug APK (with DemoMode)"
(
  cd "$ANDROID_DIR"
  ./gradlew :app:assembleDebug --no-daemon --quiet
)
[[ -f "$APK" ]] || fail "debug APK not found at $APK"

EMU_PID=""
SERIAL=""

cleanup() {
  if [[ -n "$SERIAL" ]]; then
    "$ADB" -s "$SERIAL" shell am broadcast -a com.android.systemui.demo -e command exit >/dev/null 2>&1 || true
    "$ADB" -s "$SERIAL" shell cmd uimode night no >/dev/null 2>&1 || true
  fi
  if [[ -n "$EMU_PID" ]]; then
    echo "==> shutting down emulator ($SERIAL)"
    "$ADB" -s "$SERIAL" emu kill >/dev/null 2>&1 || true
    wait "$EMU_PID" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

SERIAL="$("$ADB" devices | awk 'NR>1 && $2=="device" { print $1; exit }')"

if [[ -z "$SERIAL" ]]; then
  [[ -x "$EMULATOR" ]] || fail "no device attached and emulator not found at $EMULATOR"
  echo "==> booting AVD $AVD headless"
  "$EMULATOR" -avd "$AVD" -no-window -no-audio -no-boot-anim -gpu auto >/tmp/horizon-play-emu.log 2>&1 &
  EMU_PID=$!

  for _ in $(seq 120); do
    SERIAL="$("$ADB" devices | awk 'NR>1 && $2=="device" { print $1; exit }')"
    if [[ -n "$SERIAL" ]]; then
      BOOT="$("$ADB" -s "$SERIAL" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')"
      if [[ "$BOOT" == "1" ]]; then
        break
      fi
    fi
    sleep 2
  done
  [[ -n "$SERIAL" ]] || fail "emulator did not boot within timeout (see /tmp/horizon-play-emu.log)"
  # Let launcher & SystemUI finish settling.
  sleep 4
fi

echo "==> using device $SERIAL"
"$ADB" -s "$SERIAL" shell wm dismiss-keyguard >/dev/null 2>&1 || true
"$ADB" -s "$SERIAL" install -r -t "$APK" >/dev/null

# Enable clean SystemUI Demo Mode status bar.
"$ADB" -s "$SERIAL" shell settings put global sysui_demo_allowed 1
"$ADB" -s "$SERIAL" shell am broadcast -a com.android.systemui.demo -e command enter >/dev/null
"$ADB" -s "$SERIAL" shell am broadcast -a com.android.systemui.demo -e command battery -e plugged false -e level 100 >/dev/null
"$ADB" -s "$SERIAL" shell am broadcast -a com.android.systemui.demo -e command network -e wifi show -e level 4 -e mobile hide >/dev/null
"$ADB" -s "$SERIAL" shell am broadcast -a com.android.systemui.demo -e command notifications -e visible false >/dev/null

mkdir -p "$OUT"
rm -f "$OUT"/*.png

# Name | night_mode | status_hhmm | demoTime | span | hourHeight
SHOTS=(
  "01-day-sunrise|no|0541|05:41|day|45"
  "02-week|no|0941|09:41|week|60"
  "03-day-evening-dark|yes|1941|19:41|day|60"
  "04-week-dark|yes|0541|05:41|week|60"
)

for shot in "${SHOTS[@]}"; do
  IFS='|' read -r name night hhmm demo_time span hour_height <<<"$shot"
  echo "==> capturing $name ($span, night=$night, time=$demo_time)"
  "$ADB" -s "$SERIAL" shell cmd uimode night "$night" >/dev/null
  "$ADB" -s "$SERIAL" shell am broadcast -a com.android.systemui.demo -e command clock -e hhmm "$hhmm" >/dev/null
  "$ADB" -s "$SERIAL" shell am force-stop "$PKG"
  sleep 0.5
  "$ADB" -s "$SERIAL" shell am start -W -n "$ACTIVITY" \
    --ez demoMode true \
    --es demoTime "$demo_time" \
    --es calendarSpan "$span" \
    --ef timelineHourHeight "$hour_height" >/dev/null
  sleep 2.5
  "$ADB" -s "$SERIAL" exec-out screencap -p >"$OUT/$name.png"
done

echo "==> done: wrote screenshots to $OUT"
ls -lh "$OUT"
