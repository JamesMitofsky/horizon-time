// As much of Arduino as Adafruit_GFX needs to draw into memory on a computer.
#pragma once
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <string>
typedef uint8_t byte;
typedef bool boolean;
class __FlashStringHelper;
class String {
 public:
  String(const char* text = "") : text_(text) {}
  unsigned length() const { return text_.size(); }
  const char* c_str() const { return text_.c_str(); }

 private:
  std::string text_;
};
inline void yield() {}
