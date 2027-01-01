#include "TilsetAlert.h"

#include <cstdlib>

namespace {

constexpr int MOST_HOURS = 3;
constexpr int64_t LATEST_SECONDS = 5 * 60;
// Sunsets are about a day apart, while one sunset's computed instant can shift
// by milliseconds between readings.
constexpr int64_t SAME_SUNSET_MS = 12 * 3600000LL;

}  // namespace

int tilsetAlert(const horizon::Reading& reading, LastAlert& last) {
  if (reading.label != horizon::Label::Tilset) return 0;
  for (int hours = MOST_HOURS; hours >= 1; hours--) {
    // Seconds are floored, so "3:00" shows from 3:00:59 left.
    const int64_t late = hours * 3600 + 59 - reading.seconds;
    if (late < 0 || late >= LATEST_SECONDS) continue;
    const bool isSameSunset = std::llabs(reading.crossing - last.crossing) < SAME_SUNSET_MS;
    if (isSameSunset && last.hours <= hours) return 0;
    last = {reading.crossing, hours};
    return hours;
  }
  return 0;
}
