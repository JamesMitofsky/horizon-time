// Horizon Time (LHST), ported from packages/horizon-time/src/horizon-time.ts,
// which is the specification: read it for the reasoning behind each rule.
// Names follow the TypeScript so the two can be compared side by side.
//
// A reading counts up from the crossing just passed until the next one is
// closer, then counts down to that one:
// pastrise, tilset, pastset, tilrise.
#pragma once

#include <cstdint>
#include <optional>

namespace horizon {

enum class Label { Pastrise, Tilset, Pastset, Tilrise };

struct Reading {
  Label label;
  // The crossing the label names, in Unix milliseconds.
  int64_t crossing;
  // Whole seconds between now and that crossing. Never negative.
  int64_t seconds;
  // When the reading next changes, in Unix milliseconds.
  int64_t changesAt;

  int hours() const { return static_cast<int>(seconds / 3600); }
  int minutes() const { return static_cast<int>(seconds / 60 % 60); }
};

// The reading, and its flipside: the same instant counted from or to the
// farther of the two crossings.
struct Pair {
  Reading reading;
  Reading flipside;
};

// Horizon Time at `nowMs` (Unix milliseconds), or empty where the sun does not
// cross the horizon often enough to bracket it.
std::optional<Pair> at(int64_t nowMs, double latitude, double longitude);

const char* name(Label label);

}  // namespace horizon
