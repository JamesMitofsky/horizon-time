// Lives through days as the watch does, waking at each change of the reading,
// and checks which readings buzz. Run by scripts/check-alert.sh.
#include <TilsetAlert.h>

#include <cstdio>
#include <string>

namespace {

constexpr int64_t DAY_MS = 86400000;

// The readings that buzz from `from` on, each wake `lateMs` late and looked at
// twice, as when a button wakes the watch within the same minute.
std::string buzzes(int64_t from, int days, double latitude, double longitude, int64_t lateMs) {
  LastAlert last{};
  std::string given;
  for (int64_t now = from; now < from + days * DAY_MS;) {
    const auto pair = horizon::at(now, latitude, longitude);
    if (!pair) {
      now += 60000;
      continue;
    }
    for (int look = 0; look < 2; look++) {
      if (const int hours = tilsetAlert(pair->reading, last)) {
        char text[24];
        snprintf(text, sizeof text, "%d@%d:%02d ", hours, pair->reading.hours(), pair->reading.minutes());
        given += text;
      }
    }
    now = pair->reading.changesAt + lateMs;
  }
  return given;
}

int failures = 0;

void expect(const char* what, const std::string& actual, const std::string& expected) {
  if (actual == expected) return;
  failures++;
  fprintf(stderr, "%s\n  expected %s\n       got %s\n", what, expected.c_str(), actual.c_str());
}

}  // namespace

int main() {
  // Local midnight in Lyon on 15 January 2026 and 21 June 2026.
  constexpr int64_t WINTER = 1768431600000, SUMMER = 1781992800000;
  const std::string day = "3@3:00 2@2:00 1@1:00 ";
  expect("Winter days", buzzes(WINTER, 2, 45.76, 4.84, 0), day + day);
  expect("A summer day", buzzes(SUMMER, 1, 45.76, 4.84, 0), day);
  expect("Waking a second late", buzzes(WINTER, 1, 45.76, 4.84, 1000), day);
  // Tromsø in its polar night.
  expect("No sunset", buzzes(1766304000000, 2, 69.65, 18.96, 0), "");

  LastAlert last{};
  horizon::Reading reading{horizon::Label::Tilset, WINTER, 2 * 3600 - 120, 0};
  expect("Two minutes late", std::to_string(tilsetAlert(reading, last)), "2");
  last = {};
  reading.seconds = 2 * 3600 - 1800;
  expect("Half an hour late", std::to_string(tilsetAlert(reading, last)), "0");
  reading = {horizon::Label::Tilrise, WINTER, 2 * 3600, 0};
  expect("Before sunrise", std::to_string(tilsetAlert(reading, last)), "0");

  if (failures) return 1;
  puts("The tilset alerts come when they should.");
}
