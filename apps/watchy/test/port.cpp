// Answers scripts/check-port.mjs: for each `<at> <latitude> <longitude>` line
// on stdin, that day's crossings and the reading and flipside at that instant.
#include <cinttypes>
#include <cstdio>

#include "HorizonTime.h"
#include "SunCalc.h"

static void printCrossing(std::optional<int64_t> at) {
  if (at) printf("%" PRId64 " ", *at);
  else printf("null ");
}

static void printReading(const horizon::Reading& r) {
  printf(" %s %" PRId64 " %d:%02d %" PRId64 " %" PRId64, horizon::name(r.label), r.seconds, r.hours(),
         r.minutes(), r.crossing, r.changesAt);
}

int main() {
  int64_t at;
  double latitude, longitude;
  while (scanf("%" SCNd64 " %lf %lf", &at, &latitude, &longitude) == 3) {
    const auto day = suncalc::crossings(at, latitude, longitude);
    printCrossing(day.sunrise);
    printCrossing(day.sunset);
    if (const auto pair = horizon::at(at, latitude, longitude)) {
      printReading(pair->reading);
      printReading(pair->flipside);
    } else {
      printf("null");
    }
    printf("\n");
  }
}
