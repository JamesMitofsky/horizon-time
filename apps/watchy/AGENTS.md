# AGENTS.md — the Watchy watch face

Firmware for Watchy, an ESP32 watch with a 200×200 black-and-white e-paper
screen, in C++17 on SQFMI's Arduino library, built with PlatformIO. Paths are
relative to `apps/watchy/`. The README has setup and flashing.

- `lib/HorizonTime/` ports `packages/horizon-time/src/horizon-time.ts`, which
  is the specification. Change the TypeScript first, run `pnpm fixtures`, then
  make this follow until `pnpm watchy-check` passes. Doubles only, never
  floats, and no Arduino, so the check can run it on a computer.
- `lib/Face/` draws the face to any `Adafruit_GFX`. Keep hardware out of it:
  `pnpm watchy-preview` draws it on a computer (`test/host/` stands in for
  Arduino). Look at every preview after changing the layout.
- `src/main.cpp` joins them to the watch. The library wakes it each minute, so
  a reading can be up to a minute late: Horizon minutes run from a crossing,
  not the clock. The clock keeps UTC; only drawing converts it.
- `include/Place.h` is the watch's place, ignored by git because it is
  someone's home. With none, the face shows the clock alone, never a reading
  for a made-up place.
- `platformio.ini` has one environment per hardware revision and pins every
  library. Watchy's library also asks for unpinned copies of some; the
  "Dependency Graph" a build prints shows the ones compiled, which must be
  the pinned ones.
- `scripts/flash.sh` replaces the watch's firmware, and refuses without a
  backup. Never run it unless asked to.
