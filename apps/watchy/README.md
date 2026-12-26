# Horizon Time for Watchy

A watch face for [Watchy](https://watchy.sqfmi.com), the open-source e-paper
watch: the reading large with its label's initials beneath, inside a dial of the
day with the sun on it, and the date and the 24-hour time in the corners. Black on white by day, white on black by night. It buzzes at 3:00,
2:00 and 1:00 tilset, once for each hour left.

## Setup

Needs [uv](https://docs.astral.sh/uv/), which fetches PlatformIO and esptool.
From the repository root:

```bash
cp apps/watchy/include/Place.example.h apps/watchy/include/Place.h  # then edit it
pnpm watchy-check               # the port against the fixtures, and the alerts
pnpm watchy-build               # firmware for a v2; add -e v3 for another
pnpm watchy-preview             # the face as images, with no watch
```

## Putting it on a watch

Plug the watch in with a cable that carries data. Which revision it is matters,
since their pins differ: v1.0, v1.5 and v2.0 are ESP32s, v3 an ESP32-S3.

```bash
pnpm watchy-backup              # save what's on the watch; only reads
REV=v20 pnpm watchy-flash       # v10, v15, v20 or v3
```

`backup/` can hold the watch's Wi-Fi password, so git ignores it; keep it
private. The backup's last line of output is the command that restores it.

Flashing sets the clock to the time of the build. For a precise one, use
**Setup WiFi** and then **Sync NTP** in the watch's menu. The clock runs on
UTC, so **Set Time** there takes UTC too.
