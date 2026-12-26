// Horizon Time as a Watchy watch face. Watchy's library wakes the watch each
// minute, calls drawWatchFace, and puts it back to deep sleep.
//
// The watch's clock keeps UTC, and the face converts to the place's time as it
// draws, so daylight saving needs no resync.
#include <Face.h>
#include <HorizonTime.h>
#include <Preferences.h>
#include <Watchy.h>

#include <cstdlib>
#include <ctime>

#if __has_include("Place.h")
#include "Place.h"
#define HAS_PLACE 1
#else
#define HAS_PLACE 0
#endif

namespace {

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
    const tm local = localTime(now);
    FaceContent content{std::nullopt, local.tm_hour, local.tm_min};
#if HAS_PLACE
    if (const auto pair = horizon::at(static_cast<int64_t>(now) * 1000, PLACE_LATITUDE, PLACE_LONGITUDE))
      content.reading = pair->reading;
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

}  // namespace

void setup() {
  setenv("TZ", "UTC0", 1);
  tzset();
  const bool isReset = esp_sleep_get_wakeup_cause() == ESP_SLEEP_WAKEUP_UNDEFINED;
  watchy.init(isReset ? timeToSet() : String(""));
}

void loop() {}
