#include "Face.h"

#include <algorithm>
#include <cmath>
#include <cstdio>

#include "fonts/AlegreyaSans_Bold10pt7b.h"
#include "fonts/AlegreyaSans_Bold14pt7b.h"
#include "fonts/AlegreyaSans_Bold24pt7b.h"

namespace {

// GxEPD2's own values for its two inks, which are RGB565's.
constexpr uint16_t BLACK = 0x0000;
constexpr uint16_t WHITE = 0xFFFF;

const GFXfont& READING_FONT = AlegreyaSans_Bold24pt7b;
const GFXfont& LABEL_FONT = AlegreyaSans_Bold14pt7b;
const GFXfont& CORNER_FONT = AlegreyaSans_Bold10pt7b;

// The dial: a day once round, midday at the top, so a degree is four minutes.
// Its centre falls between pixels, as the screen's does.
constexpr float CENTER_X = 99.5f;
constexpr float CENTER_Y = 91.5f;
constexpr float RADIUS = 77;
constexpr float RING_THICKNESS = 2;
constexpr float COUNT_THICKNESS = 6;
constexpr float SUN_ORBIT = 64;
constexpr int16_t SUN_RADIUS = 5;
// What's left open either side of each crossing, in degrees.
constexpr float GAP = 2.5f;

constexpr int16_t READING_BASELINE = 95;
constexpr int16_t LABEL_BASELINE = 123;
constexpr int16_t CORNER_BASELINE = 190;
constexpr int16_t CORNER_MARGIN = 10;

constexpr float DAY_MS = 86400000;
constexpr float RADIANS = static_cast<float>(M_PI) / 180;

struct Bounds {
  int16_t x;
  int16_t width;
};

Bounds measure(Adafruit_GFX& screen, const GFXfont& font, const char* text) {
  int16_t x, y;
  uint16_t width, height;
  screen.setFont(&font);
  screen.getTextBounds(text, 0, 0, &x, &y, &width, &height);
  return {x, static_cast<int16_t>(width)};
}

// Draws `text` with its ink, not its advance, set against `anchor`: starting
// there at an `align` of 0, centred on it at 0.5 and ending there at 1.
void drawText(Adafruit_GFX& screen, const GFXfont& font, const char* text, int16_t anchor, float align,
              int16_t baseline) {
  const Bounds bounds = measure(screen, font, text);
  screen.setCursor(anchor - lroundf(bounds.width * align) - bounds.x, baseline);
  screen.print(text);
}

// `length` degrees of the dial, clockwise from `from`, which counts clockwise
// from the top.
void drawArc(Adafruit_GFX& screen, float from, float length, float thickness, uint16_t ink) {
  if (length <= 0) return;
  const float inner = RADIUS - thickness / 2, outer = RADIUS + thickness / 2;
  for (int16_t y = floorf(CENTER_Y - outer); y <= ceilf(CENTER_Y + outer); y++) {
    for (int16_t x = floorf(CENTER_X - outer); x <= ceilf(CENTER_X + outer); x++) {
      const float dx = x - CENTER_X, dy = y - CENTER_Y;
      const float squared = dx * dx + dy * dy;
      if (squared < inner * inner || squared >= outer * outer) continue;
      float along = fmodf(atan2f(dx, -dy) / RADIANS - from, 360);
      if (along < 0) along += 360;
      if (along <= length) screen.drawPixel(x, y, ink);
    }
  }
}

// The labels' initials, as the iOS app's gutter and the Garmin face have them.
const char* initials(horizon::Label label) {
  switch (label) {
    case horizon::Label::Pastrise: return "PR";
    case horizon::Label::Tilset: return "TS";
    case horizon::Label::Pastset: return "PS";
    case horizon::Label::Tilrise: return "TR";
  }
  return "";
}

bool isNight(horizon::Label label) {
  return label == horizon::Label::Pastset || label == horizon::Label::Tilrise;
}

// The day above and the night below, parted at sunrise on the left and sunset
// on the right, with the sun where it is now. The arc between the sun and the
// crossing it's counted from or to is heavy: that's the reading.
void drawDial(Adafruit_GFX& screen, const horizon::Pair& pair, int64_t now, uint16_t ink) {
  const int64_t previous = std::min(pair.reading.crossing, pair.flipside.crossing);
  const int64_t next = std::max(pair.reading.crossing, pair.flipside.crossing);
  const float phase = (next - previous) / DAY_MS * 360;
  const float start = (isNight(pair.reading.label) ? 180 : 0) - phase / 2;
  const float sun = start + (now - previous) / DAY_MS * 360;

  drawArc(screen, start + GAP, phase - 2 * GAP, RING_THICKNESS, ink);
  drawArc(screen, start + phase + GAP, 360 - phase - 2 * GAP, RING_THICKNESS, ink);
  if (pair.reading.crossing == previous) {
    drawArc(screen, start + GAP, sun - start - GAP, COUNT_THICKNESS, ink);
  } else {
    drawArc(screen, sun, start + phase - GAP - sun, COUNT_THICKNESS, ink);
  }
  screen.fillCircle(lroundf(CENTER_X + SUN_ORBIT * sinf(sun * RADIANS)),
                    lroundf(CENTER_Y - SUN_ORBIT * cosf(sun * RADIANS)), SUN_RADIUS, ink);
}

}  // namespace

void drawFace(Adafruit_GFX& screen, const FaceContent& content) {
  const bool dark = content.horizon && isNight(content.horizon->reading.label);
  const uint16_t ink = dark ? WHITE : BLACK;
  screen.fillScreen(dark ? BLACK : WHITE);
  screen.setTextColor(ink);
  screen.setTextWrap(false);
  const int16_t width = screen.width();

  static constexpr const char* MONTHS[] = {"JAN", "FEB", "MAR", "APR", "MAY", "JUN",
                                           "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"};
  char date[8];
  snprintf(date, sizeof date, "%s %d", MONTHS[content.local.tm_mon], content.local.tm_mday);
  drawText(screen, CORNER_FONT, date, CORNER_MARGIN, 0, CORNER_BASELINE);

  char clock[8];
  snprintf(clock, sizeof clock, "%02d:%02d", content.local.tm_hour, content.local.tm_min);
  if (!content.horizon) {
    drawText(screen, READING_FONT, clock, width / 2, 0.5f, READING_BASELINE);
    return;
  }
  drawText(screen, CORNER_FONT, clock, width - CORNER_MARGIN, 1, CORNER_BASELINE);

  const horizon::Reading& reading = content.horizon->reading;
  char count[8];
  snprintf(count, sizeof count, "%d:%02d", reading.hours(), reading.minutes());
  drawText(screen, READING_FONT, count, width / 2, 0.5f, READING_BASELINE);
  drawText(screen, LABEL_FONT, initials(reading.label), width / 2, 0.5f, LABEL_BASELINE);
  drawDial(screen, *content.horizon, content.now, ink);
}
