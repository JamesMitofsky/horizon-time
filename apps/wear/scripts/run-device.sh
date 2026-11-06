#!/usr/bin/env bash
# Builds this checkout's app and face, installs both on the Wear OS watch or
# emulator adb is connected to, sets the face, and opens the app, which is
# where the place is found. `pnpm wear` runs it from the repository root.
#
# With more than one device connected, pick one with ANDROID_SERIAL, as adb
# itself takes it.
set -euo pipefail

cd "$(dirname "$0")/.."

./gradlew :app:assembleDebug :face:assembleDebug

adb install -r app/build/outputs/apk/debug/app-debug.apk
adb install -r face/build/outputs/apk/debug/face-debug.apk

# The system's own debug hook for Watch Face Format faces: sets the face
# without the picker.
adb shell am broadcast -a com.google.android.wearable.app.DEBUG_SURFACE \
  --es operation set-watchface \
  --es watchFaceId com.ordinaryshapes.horizontime.watchfacepush.face

adb shell am start -n com.ordinaryshapes.horizontime/.MainActivity
