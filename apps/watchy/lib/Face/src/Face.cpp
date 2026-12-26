#include "Face.h"

#include <Fonts/FreeSans18pt7b.h>
#include <Fonts/FreeSansBold12pt7b.h>
#include <Fonts/FreeSansBold24pt7b.h>

#include <cstdio>

namespace {

// GxEPD2's own values for its two inks, which are RGB565's.
constexpr uint16_t BLACK = 0x0000;
constexpr uint16_t WHITE = 0xFFFF;

constexpr int16_t READING_BASELINE = 90;
constexpr int16_t CLOCK_BASELINE = 144;
constexpr int16_t LABEL_GAP = 8;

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

// Draws `text` with its ink, not its advance, starting at `left`.
void drawAt(Adafruit_GFX& screen, const GFXfont& font, const char* text, int16_t left, int16_t baseline) {
  const Bounds bounds = measure(screen, font, text);
  screen.setCursor(left - bounds.x, baseline);
  screen.print(text);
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

}  // namespace

void drawFace(Adafruit_GFX& screen, const FaceContent& content) {
  const bool dark = content.reading && isNight(content.reading->label);
  screen.fillScreen(dark ? BLACK : WHITE);
  screen.setTextColor(dark ? WHITE : BLACK);
  screen.setTextWrap(false);
  const int16_t width = screen.width();

  if (content.reading) {
    char reading[8];
    snprintf(reading, sizeof reading, "%d:%02d", content.reading->hours(), content.reading->minutes());
    const char* label = initials(content.reading->label);
    const int16_t readingWidth = measure(screen, FreeSansBold24pt7b, reading).width;
    const int16_t labelWidth = measure(screen, FreeSansBold12pt7b, label).width;
    const int16_t left = (width - readingWidth - LABEL_GAP - labelWidth) / 2;
    drawAt(screen, FreeSansBold24pt7b, reading, left, READING_BASELINE);
    drawAt(screen, FreeSansBold12pt7b, label, left + readingWidth + LABEL_GAP, READING_BASELINE);
  }

  char clock[8];
  snprintf(clock, sizeof clock, "%02d:%02d", content.hour, content.minute);
  const int16_t clockWidth = measure(screen, FreeSans18pt7b, clock).width;
  drawAt(screen, FreeSans18pt7b, clock, (width - clockWidth) / 2, CLOCK_BASELINE);
}
