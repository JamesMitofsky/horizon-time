#pragma once
#include "Arduino.h"
class Print {
 public:
  virtual ~Print() = default;
  virtual size_t write(uint8_t c) = 0;
  size_t print(const char* text) {
    size_t written = 0;
    while (*text) written += write(static_cast<uint8_t>(*text++));
    return written;
  }
};
