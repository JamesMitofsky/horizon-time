#include "HorizonTime.h"

#include <algorithm>

#include "SunCalc.h"

namespace horizon {
namespace {

constexpr int64_t DAY_MS = 86400000;
constexpr int64_t MINUTE_MS = 60000;

struct Crossing {
  int64_t at;
  bool isSunrise;
};

Label labelFor(bool isElapsed, bool isSunrise) {
  if (isElapsed) return isSunrise ? Label::Pastrise : Label::Pastset;
  return isSunrise ? Label::Tilrise : Label::Tilset;
}

// `now` counted up from the previous crossing, or down to the next.
Reading count(int64_t now, const Crossing& previous, const Crossing& next, bool isElapsed) {
  const int64_t sincePrevious = now - previous.at;
  const int64_t untilNext = next.at - now;
  const Crossing& crossing = isElapsed ? previous : next;
  const int64_t distance = isElapsed ? sincePrevious : untilNext;

  // Seconds are floored, so a count up changes as it reaches the next whole
  // minute, and a count down the millisecond after it leaves one.
  const int64_t untilMinuteTick = isElapsed ? MINUTE_MS - distance % MINUTE_MS : distance % MINUTE_MS + 1;
  // The pair changes hands at the first whole millisecond past the phase's
  // midpoint, and at the next crossing.
  const int64_t untilSwitch =
      sincePrevious <= untilNext ? (previous.at + next.at) / 2 + 1 - now : untilNext;

  return {labelFor(isElapsed, crossing.isSunrise), crossing.at, distance / 1000,
          now + std::max<int64_t>(1, std::min(untilMinuteTick, untilSwitch))};
}

}  // namespace

std::optional<Pair> at(int64_t nowMs, double latitude, double longitude) {
  // The last crossing at or before now and the first after it, from the three
  // days around now: the pair can straddle a calendar boundary either way.
  std::optional<Crossing> previous;
  std::optional<Crossing> next;
  const auto consider = [&](std::optional<int64_t> when, bool isSunrise) {
    if (!when) return;
    if (*when <= nowMs) {
      if (!previous || *when >= previous->at) previous = Crossing{*when, isSunrise};
    } else if (!next || *when < next->at) {
      next = Crossing{*when, isSunrise};
    }
  };
  for (int offset = -1; offset <= 1; offset++) {
    const auto day = suncalc::crossings(nowMs + offset * DAY_MS, latitude, longitude);
    consider(day.sunrise, true);
    consider(day.sunset, false);
  }
  if (!previous || !next) return std::nullopt;

  // Ties hold on the elapsed half.
  const bool isElapsed = nowMs - previous->at <= next->at - nowMs;
  return Pair{count(nowMs, *previous, *next, isElapsed), count(nowMs, *previous, *next, !isElapsed)};
}

const char* name(Label label) {
  switch (label) {
    case Label::Pastrise: return "pastrise";
    case Label::Tilset: return "tilset";
    case Label::Pastset: return "pastset";
    case Label::Tilrise: return "tilrise";
  }
  return "";
}

}  // namespace horizon
