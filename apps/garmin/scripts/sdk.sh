# shellcheck shell=bash
# Sourced by the other scripts here: finds Garmin's Connect IQ SDK, the
# developer key that signs every build, and the device to build for, and
# fails with what to do when one is missing.
#
#   CIQ_SDK                the SDK's folder; otherwise the one the SDK
#                          Manager last made current, otherwise monkeyc on PATH
#   GARMIN_DEVELOPER_KEY   the key, in DER (default ~/.garmin/developer_key.der)
#   DEVICE                 a Connect IQ product id from manifest.xml, such
#                          as venu3s or fr265; otherwise the Forerunner 965
#                          (fr965), the watch the face was first made for

GARMIN_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
KEY="${GARMIN_DEVELOPER_KEY:-$HOME/.garmin/developer_key.der}"

DEVICE="${DEVICE:-fr965}"

# The face builds only for the watches manifest.xml lists, each with fonts
# for its screen; catch a typo here rather than in monkeyc's error.
if ! grep -q "<iq:product id=\"$DEVICE\"/>" "$GARMIN_DIR/manifest.xml"; then
  echo "DEVICE=$DEVICE isn't one of the watches in manifest.xml." >&2
  exit 1
fi

find_sdk() {
  if [ -n "${CIQ_SDK:-}" ]; then
    printf '%s\n' "${CIQ_SDK%/}"
    return
  fi
  # The SDK Manager writes the current SDK's path here, on macOS and Linux.
  local cfg
  for cfg in \
    "$HOME/Library/Application Support/Garmin/ConnectIQ/current-sdk.cfg" \
    "$HOME/.Garmin/ConnectIQ/current-sdk.cfg"; do
    if [ -f "$cfg" ]; then
      local path
      path="$(tr -d '\r\n' <"$cfg")"
      printf '%s\n' "${path%/}"
      return
    fi
  done
  if command -v monkeyc >/dev/null 2>&1; then
    dirname "$(dirname "$(command -v monkeyc)")"
    return
  fi
  return 1
}

if ! SDK="$(find_sdk)" || [ ! -x "$SDK/bin/monkeyc" ]; then
  cat >&2 <<'MESSAGE'
Can't find the Connect IQ SDK. Install it with Garmin's SDK Manager
(https://developer.garmin.com/connect-iq/sdk/), download an SDK and the
devices you'll build for in it (the Forerunner 965 is the default), or point
CIQ_SDK at the SDK's folder.
MESSAGE
  exit 1
fi
SDK_BIN="$SDK/bin"

if [ ! -f "$KEY" ]; then
  cat >&2 <<MESSAGE
No developer key at $KEY. Make one, once, and keep it: the Connect IQ Store
only accepts updates signed with the key that signed the first upload.

  mkdir -p ~/.garmin && cd ~/.garmin
  openssl genrsa -out developer_key.pem 4096
  openssl pkcs8 -topk8 -inform PEM -outform DER -in developer_key.pem \\
    -out developer_key.der -nocrypt

Or point GARMIN_DEVELOPER_KEY at one you have.
MESSAGE
  exit 1
fi

mkdir -p "$GARMIN_DIR/build"

# The simulator listens for monkeydo; start it if it isn't running, and give
# it a moment to come up.
start_simulator() {
  if pgrep -f 'ConnectIQ.app|connectiq/bin/simulator|/bin/simulator' >/dev/null 2>&1; then
    return
  fi
  echo "Starting the Connect IQ simulator…"
  "$SDK_BIN/connectiq" >/dev/null 2>&1 &
  sleep "${SIMULATOR_WAIT:-6}"
}
