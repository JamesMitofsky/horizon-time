// Horizon Time as a Watchy watch face. Watchy's library wakes the watch, calls
// drawWatchFace, and puts it back to deep sleep. On V3 it wakes as the reading
// changes, and the clock beneath changes with it; other revisions' clock chips
// wake them as the clock's minute does.
//
// The watch's clock keeps UTC, and the face converts to the place's time as it
// draws, so daylight saving needs no resync.
#include <Face.h>
#include <HorizonTime.h>
#include <Preferences.h>
#include <TilsetAlert.h>
#include <Watchy.h>

#include <algorithm>
#include <cstdlib>
#include <ctime>

#if __has_include("Place.h")
#include "Place.h"
#define HAS_PLACE 1
#else
#define HAS_PLACE 0
#endif

namespace {

// When this waking drew the face, or 0 if it hasn't.
time_t drawnAt = 0;

tm localTime(time_t now) {
  tm local;
#if HAS_PLACE
  // Put back to UTC straight after, since on V3 Watchy's library reads and
  // sets the clock through the process's time zone.
  setenv("TZ", PLACE_TZ, 1);
  tzset();
  localtime_r(&now, &local);
  setenv("TZ", "UTC0", 1);
  tzset();
#else
  gmtime_r(&now, &local);
#endif
  return local;
}

class HorizonFace : public Watchy {
 public:
  using Watchy::Watchy;

  void drawWatchFace() override {
    const time_t now = makeTime(currentTime);
    drawnAt = now;
    const tm local = localTime(now);
    FaceContent content{static_cast<int64_t>(now) * 1000, local, std::nullopt};
#if HAS_PLACE
    content.horizon = horizon::at(content.now, PLACE_LATITUDE, PLACE_LONGITUDE);
#endif
    drawFace(display, content);
  }
};

String asWatchyDate(time_t at) {
  tm utc;
  gmtime_r(&at, &utc);
  char text[24];
  strftime(text, sizeof text, "%Y:%m:%d:%H:%M:%S", &utc);
  return text;
}

// The time to set the clock to on a reset, or "" to leave it alone.
// Newly flashed firmware takes the time it was built: whatever ran before may
// have kept local time. After that the clock chip is trusted.
String timeToSet() {
  Preferences store;
  store.begin("horizon", false);
  const bool isNewlyFlashed = store.getULong("build", 0) != BUILD_EPOCH;
  if (isNewlyFlashed) store.putULong("build", BUILD_EPOCH);
  store.end();
#ifdef ARDUINO_ESP32S3_DEV
  // V3 has no clock chip, and its library sets the clock on every reset
  // whatever it's given, so it has to be given a time.
  const time_t now = time(nullptr);
  return asWatchyDate(isNewlyFlashed || now < BUILD_EPOCH ? BUILD_EPOCH : now);
#else
  return isNewlyFlashed ? asWatchyDate(BUILD_EPOCH) : String("");
#endif
}

watchySettings settings() {
  watchySettings s{};
  s.ntpServer = "pool.ntp.org";
  s.gmtOffset = 0;
  s.vibrateOClock = false;
  return s;
}

HorizonFace watchy(settings());

#if HAS_PLACE
RTC_DATA_ATTR LastAlert lastAlert;

time_t readClock() {
  tmElements_t clock;
  Watchy::RTC.read(clock);
  return makeTime(clock);
}

std::optional<horizon::Pair> horizonAt(time_t at) {
  return horizon::at(static_cast<int64_t>(at) * 1000, PLACE_LATITUDE, PLACE_LONGITUDE);
}

// One buzz for each hour of tilset left.
void buzzIfDue() {
  const auto pair = horizonAt(readClock());
  if (!pair) return;
  const int hours = tilsetAlert(pair->reading, lastAlert);
  // The motor switches on and off by turns, so an even count leaves it off.
  if (hours > 0) watchy.vibMotor(200, hours * 2);
}

#ifdef ARDUINO_ESP32S3_DEV
// Replaces the library's wake at the clock's next minute with one at the
// reading's next change. The menu keeps the library's, which times it out.
void wakeAtNextReading() {
  if (guiState != WATCHFACE_STATE) return;
  const time_t now = readClock();
  // From what's on the screen, in case the reading has changed since.
  const auto pair = horizonAt(drawnAt ? drawnAt : now);
  if (!pair) return;
  // The first whole second to show the new reading, since the clock is read
  // in whole seconds, and a little over so as not to wake just before it.
  const int64_t changesAt = (pair->reading.changesAt + 999) / 1000;
  const int64_t seconds = std::clamp<int64_t>(changesAt - now, 0, 60);
  esp_sleep_enable_timer_wakeup(seconds * 1000000 + 100000);
}
#endif
#endif

}  // namespace

// The library's last act on every waking, whichever way it went. It can't be
// overridden there, so platformio.ini has the linker send the call here.
extern "C" void __real_esp_deep_sleep_start();
extern "C" void __wrap_esp_deep_sleep_start() {
#if HAS_PLACE
  buzzIfDue();
#ifdef ARDUINO_ESP32S3_DEV
  wakeAtNextReading();
#endif
#endif
  __real_esp_deep_sleep_start();
}

void setup() {
  setenv("TZ", "UTC0", 1);
  tzset();
  const bool isReset = esp_sleep_get_wakeup_cause() == ESP_SLEEP_WAKEUP_UNDEFINED;
  watchy.init(isReset ? timeToSet() : String(""));
}

void loop() {}
