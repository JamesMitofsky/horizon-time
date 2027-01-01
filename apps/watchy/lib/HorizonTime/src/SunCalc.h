// The rise-and-set part of suncalc 2.0.2's `getTimes`, which Horizon Time
// (packages/horizon-time) is built on. It follows apps/garmin's SunCalc.mc
// and apps/ios/HorizonTimeKit's SunCalc.swift, formula for formula.
//
// Every value is a double, never a float: a Julian day near 2.46 million has
// only a quarter of a day's resolution in a float. The order of operations is
// kept as the JavaScript writes it, so rounding happens the same way.
//
// Plain C++ with no Arduino in it, so scripts/check-port.mjs can run it on a
// computer against the fixtures.
#pragma once

#include <cstdint>
#include <optional>

namespace suncalc {

struct Crossings {
  std::optional<int64_t> sunrise;
  std::optional<int64_t> sunset;
};

// Sunrise and sunset, in Unix milliseconds, for the UTC solar day `atMs`
// falls in: `sunCrossings` in the specification. Either is empty where the
// sun doesn't make that crossing that day.
Crossings crossings(int64_t atMs, double latitude, double longitude);

}  // namespace suncalc
