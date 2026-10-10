#!/usr/bin/env bash
#
# Open the app in Xcode and run it on a simulator, as if you'd pressed Run,
# then wait until it's up or the build has failed.
#
# The .xcodeproj is generated and ignored, so every run regenerates it from
# project.yml first, picking up files added or removed since. RootView.swift,
# which holds the whole-app previews, opens in the editor too.
#
# The simulator is one that's already booted, or else the first iPhone
# simulator Xcode offers. The first run asks to let your terminal control
# Xcode (System Settings -> Privacy & Security -> Automation).
#
# Usage (from anywhere):
#   apps/ios/scripts/open-in-xcode.sh               open, then run
#   apps/ios/scripts/open-in-xcode.sh --no-run      open only, for previews
#   SIMULATOR="iPhone 17e" apps/ios/scripts/open-in-xcode.sh
#
# Env:
#   SIMULATOR  run on the simulator with this name, as Xcode shows it.

set -euo pipefail

cd "$(dirname "$0")/.."

PROJECT_PATH="$(pwd)/HorizonCalendar.xcodeproj"
SCHEME="HorizonCalendar"
# PRODUCT_BUNDLE_IDENTIFIER in project.yml.
BUNDLE_ID="com.ordinaryshapes.horizoncalendar"
RUN=1
SIMULATOR="${SIMULATOR:-}"
# How long a build and launch may take before giving up on watching it.
LAUNCH_TIMEOUT_SECONDS=600

fail() {
  echo "error: $*" >&2
  exit 1
}

for arg in "$@"; do
  case "$arg" in
    --no-run) RUN=0 ;;
    *) fail "unknown option: $arg (expected --no-run)" ;;
  esac
done

command -v xcodebuild >/dev/null || fail "xcodebuild not found — install Xcode"
command -v xcodegen >/dev/null || fail "xcodegen not found — brew install xcodegen"

echo "==> generating HorizonCalendar.xcodeproj from project.yml"
xcodegen --quiet

# Each AppleScript below takes its values as arguments rather than having
# them spliced into its text, so a path or name with quotes in it can't
# break it.

# Simulators already booted, which are quicker to run on than starting another.
BOOTED_UDIDS="$(xcrun simctl list devices booted | grep -oE '[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}' || true)"

# Opens the project, and when running, picks the simulator and prints its
# UDID. A function rather than inline in $(...), where the bash macOS ships
# misreads an apostrophe in the heredoc.
open_project() {
  osascript - "$PROJECT_PATH" "$SCHEME" "$RUN" "$SIMULATOR" "$BOOTED_UDIDS" <<'APPLESCRIPT'
on run argv
  set projectPath to item 1 of argv
  set schemeName to item 2 of argv
  set shouldRun to (item 3 of argv) is "1"
  set simulatorName to item 4 of argv
  set bootedUDIDs to item 5 of argv

  tell application "Xcode"
    activate
    set workspace to open projectPath
    -- Anything sent before the workspace has loaded is an error.
    set waited to 0
    repeat until loaded of workspace
      if waited ≥ 60 then error "Xcode took over a minute to load the project."
      delay 1
      set waited to waited + 1
    end repeat
    set active scheme of workspace to scheme schemeName of workspace

    if not shouldRun then return ""

    -- Xcode lists its destinations a moment after the project loads.
    set waited to 0
    repeat
      set simulators to (run destinations of workspace whose platform is "iphonesimulator")
      if simulators is not {} then exit repeat
      if waited ≥ 30 then error "Xcode offers no iOS simulator. Add one under Window → Devices and Simulators."
      delay 1
      set waited to waited + 1
    end repeat

    -- Xcode's own choice can't be read back (getting the active run
    -- destination is an error in Xcode 27), so the script always picks.
    set chosen to missing value
    if simulatorName is not "" then
      set matching to (run destinations of workspace whose platform is "iphonesimulator" and name is simulatorName)
      if matching is {} then error "No simulator named " & simulatorName & "."
      set chosen to item 1 of matching
    else
      repeat with destination in simulators
        if bootedUDIDs contains (device identifier of device of destination) then
          set chosen to contents of destination
          exit repeat
        end if
      end repeat
      if chosen is missing value then
        -- Not "Any iOS Simulator Device", which can't run anything.
        set iPhones to (run destinations of workspace whose platform is "iphonesimulator" and name contains "iPhone")
        if iPhones is {} then error "Xcode offers no iPhone simulator. Add one under Window → Devices and Simulators."
        set chosen to item 1 of iPhones
      end if
    end if

    set active run destination of workspace to chosen
    return device identifier of device of chosen
  end tell
end run
APPLESCRIPT
}

echo "==> opening it in Xcode"
UDID="$(open_project)"

# Opens in the project's window, now that it's open.
xed HorizonCalendar/RootView.swift

if [[ "$RUN" == "0" ]]; then
  echo "==> opened. Show the canvas with ⌥⌘↩ for the previews."
  exit 0
fi

# So a copy left running from before isn't mistaken for the new launch. Fails
# harmlessly when the simulator is shut down or the app isn't running.
xcrun simctl terminate "$UDID" "$BUNDLE_ID" >/dev/null 2>&1 || true

echo "==> building and running"
osascript - "$PROJECT_PATH" >/dev/null <<'APPLESCRIPT'
on run argv
  tell application "Xcode" to run (open (item 1 of argv))
end run
APPLESCRIPT

# Xcode reports a run as "running" from the start of the build until the app
# quits, so the app's own process in the simulator is what says it's up.
# Until then, a finished action means the build or launch didn't work.
action_result() {
  osascript - "$PROJECT_PATH" <<'APPLESCRIPT'
on run argv
  tell application "Xcode"
    set action to last scheme action result of (open (item 1 of argv))
    if not (completed of action) then return "running"
    set message to error message of action
    if message is missing value then set message to ""
    return (status of action as text) & tab & message
  end tell
end run
APPLESCRIPT
}

for ((second = 0; second < LAUNCH_TIMEOUT_SECONDS; second++)); do
  if xcrun simctl spawn "$UDID" launchctl list 2>/dev/null | grep -q "UIKitApplication:$BUNDLE_ID\["; then
    echo "==> running in the simulator"
    exit 0
  fi
  result="$(action_result)"
  if [[ "$result" != "running" ]]; then
    status="${result%%$'\t'*}"
    message="${result#*$'\t'}"
    fail "run $status${message:+: $message} — see Xcode's Issue navigator (⌘5)"
  fi
  sleep 1
done
fail "still not running after $((LAUNCH_TIMEOUT_SECONDS / 60)) minutes — see Xcode"
