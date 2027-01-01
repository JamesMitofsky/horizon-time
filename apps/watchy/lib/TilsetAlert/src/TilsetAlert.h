// When to buzz as sunset nears: as the reading comes to 3:00, 2:00 and 1:00
// tilset. No Arduino here, so scripts/check-alert.sh can run it on a computer.
#pragma once

#include <HorizonTime.h>

#include <cstdint>

// The last alert given. Plain data, so it can be kept through deep sleep.
struct LastAlert {
  int64_t crossing;
  int hours;
};

// The hours of tilset to buzz for now, or 0 for none. Each is given once per
// sunset, and up to a few minutes late if the watch was busy at the time.
int tilsetAlert(const horizon::Reading& reading, LastAlert& last);
