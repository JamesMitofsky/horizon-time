// Where the watch is. Copy this to Place.h, which git ignores, and fill it in:
// Watchy has no GPS, so the firmware carries its place. Without a Place.h the
// face shows the clock alone, in UTC.
#pragma once

constexpr double PLACE_LATITUDE = 45.76;
constexpr double PLACE_LONGITUDE = 4.84;
// The place's clock as a POSIX TZ rule, which carries its daylight saving.
// The last line of the matching file in /usr/share/zoneinfo is this rule:
//   tail -1 /usr/share/zoneinfo/Europe/Paris
constexpr char PLACE_TZ[] = "CET-1CEST,M3.5.0,M10.5.0/3";
