// What the face looks like, apart from the watch it's on: it draws to any
// Adafruit_GFX, so test/preview.cpp can draw it on a computer too.
#pragma once

#include <Adafruit_GFX.h>
#include <HorizonTime.h>

#include <cstdint>
#include <ctime>
#include <optional>

struct FaceContent {
  // Unix milliseconds.
  int64_t now;
  // The same instant on the place's clock.
  tm local;
  // Empty with no place, or on a day the sun doesn't both rise and set.
  std::optional<horizon::Pair> horizon;
};

// Black on white by day and white on black by night, so the ground itself
// says which phase is under way.
void drawFace(Adafruit_GFX& screen, const FaceContent& content);
