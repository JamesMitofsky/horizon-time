# Sourced by the scripts that talk to a watch: sets `port` to the one USB
# serial port there is, or to PORT where that's given.
port="${PORT:-}"
if [ -z "$port" ]; then
  shopt -s nullglob
  ports=(/dev/cu.usb* /dev/cu.wchusb* /dev/cu.SLAB* /dev/ttyUSB* /dev/ttyACM*)
  shopt -u nullglob
  if [ "${#ports[@]}" -eq 0 ]; then
    echo "No watch found. Check that the cable carries data, and plug it straight into the computer." >&2
    exit 1
  fi
  if [ "${#ports[@]}" -gt 1 ]; then
    echo "More than one serial port; name the watch's, as PORT=…:" >&2
    printf '  %s\n' "${ports[@]}" >&2
    exit 1
  fi
  port="${ports[0]}"
fi
esptool() { uv tool run --from esptool==5.7.0 esptool "$@"; }
