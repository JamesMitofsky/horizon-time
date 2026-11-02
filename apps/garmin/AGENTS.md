# AGENTS.md — the Garmin watch face

Horizon Time for Garmin, a Connect IQ watch face in Monkey C, made for the
Forerunner 955 and 965. Paths below are relative to `apps/garmin/`; the repository's
layout and checks are in the root `AGENTS.md`.

The face shows the reading large, its label's initials beneath (`PR`, `TS`,
`PS`, `TR`, as the iOS app's gutter has them), and the clock's time,
24-hour, beneath that in smaller grey type. Around the edge, a ring fills
clockwise from six as the phase under way runs, sunrise to sunset by
day and sunset to sunrise by night (`source/PhaseRing.mc`). It leaves out
the flipside, which the port still computes and the checks still test.

- `manifest.xml` — a watch face for `fr955` (the 955 and 955 Solar), a MIP
  screen, and `fr965`, an AMOLED one. Its application id is the face's
  identity on the watch and in the Store, so it never changes. Before
  adding a product, check which of the two its screen sleeps like (MIP with
  partial updates, or AMOLED with burn-in rules and none) and look at the
  face on it in the simulator.
- `monkey.jungle` builds the face from `source/` and `resources/`;
  `test.jungle` adds `test/` and the generated `build/fixtures/`, so no test
  code reaches the watch.
- `source/SunCalc.mc` and `source/HorizonTime.mc` port
  `packages/horizon-time/src/horizon-time.ts`, which is the specification,
  and only its reading and flipside. Change the TypeScript first, run
  `pnpm fixtures`, then make these follow until `pnpm garmin-check` passes.
  They follow the Swift port (`apps/ios/HorizonTimeKit`) formula for
  formula: suncalc in Doubles, every literal with a `d` (Monkey C's default
  decimal is a 32-bit Float, which can't hold a Julian day to better than a
  quarter of a day), and its operations in the JavaScript's order.
  Instants are Unix milliseconds in Longs. `HorizonTime.Clock` keeps each
  day's crossings by suncalc's day number, which is all they depend on, so
  it answers exactly as the specification does while solving each day once.
- `source/HorizonTimeView.mc` — the face. A Horizon minute ticks over at the
  crossing's own second, but a sleeping face is redrawn only on the clock's
  minute, so it also takes the 955's once-a-second partial update. That
  update does nothing until a reading's `changesAt` passes, then repaints
  only the band that changed, and only inside the ring, so a reading is
  never more than a second late and the ring waits for the minute.
  The minute update solves the coming days ahead of time (`Clock.warm`), so
  a partial update only ever does arithmetic: keep solar maths, resource
  loads and allocation off that path, because the system stops partial
  updates for good when their average cost goes over its budget
  (`HorizonTimeDelegate`). Awake, the face is white on black on both
  screens. An AMOLED screen has no partial updates and, asleep with
  always-on display, `requiresBurnInProtection`: no more than a tenth of
  its pixels lit and none for over three minutes. There the face draws only
  the reading, without the ring, whose pixels can't move: dim, striped over every other row with the rows swapped each
  minute so no pixel is lit two minutes running, and drifting to wear the
  screen evenly. It can be up to a minute late asleep. Keep any change to
  the asleep view within those rules.
- `source/Place.mc` — where the watch is. A face can't turn the GPS on, so
  it takes coordinates typed into its settings when they're switched on,
  otherwise the newer of the last GPS fix and the synced weather's place,
  otherwise the last place either gave, from storage. It writes storage
  only when the place moves.
- `resources/` — strings, the settings (a place to type in), and the
  launcher icon, the site's favicon mark (`apps/web/public/favicon.svg`)
  without its dark-mode style. Keep the two in step.

## Checking the port

Two checks, because Garmin's SDK downloads only behind a Garmin account and
its tests need its simulator, so neither runs in CI:

- `scripts/check-port.mjs` (`pnpm garmin-check`, and CI) runs
  `SunCalc.mc` and `HorizonTime.mc` themselves under Node, translated to
  JavaScript, against every fixture, to the millisecond (V8's `Math` is
  fdlibm everywhere, so there is nothing to tolerate), plus the ties at
  crossings and phase midpoints the fixtures never land on. It emulates
  Monkey C's numbers: integers run as BigInts, Doubles as numbers, and
  mixing them without `toDouble()`/`toLong()` throws, so a conversion the
  watch would make silently fails here with its line.
- `scripts/test-simulator.sh` (`pnpm garmin-test`) runs the Connect IQ unit
  tests in `test/` in the simulator, against a sample of the fixtures that
  `scripts/fixture-tests.mjs` writes into `build/fixtures/` on each run,
  within two milliseconds as the Swift port allows. It's what proves the
  port compiles and that Garmin's VM handles its numbers as the Node check
  assumes. Run it after changing either file.

The Node check reads only the Monkey C those two files are written in. Keep
to it there, or extend the translator in step:

- No Float literals: every decimal is a Double (`1.0d`), every integer
  either a Number or a Long (`60000l`), and conversions are explicit.
- Code lives in modules, and classes inside a module. Members are reached
  through `self`, and a module's members from a class inside it through the
  module's name (`HorizonTime.MINUTE_MS`), never bare.
- No module-level `var`, no dictionaries, symbols, `has`, `instanceof`,
  inheritance or annotations, and no `Toybox` module but `Math` and `Lang`'s
  `toLong`, `toNumber`, `toDouble`, `format`, `size` and `add`. Anything
  else belongs in `HorizonTimeView.mc` or `Place.mc`, which the check
  doesn't read.

## Running it

`pnpm garmin` builds this checkout and runs it in the simulator, on the
first of the manifest's watches whose device is downloaded or `$DEVICE`,
into `build/HorizonTime-sim.prg`, and `pnpm garmin-watch` does so again on
every save (`scripts/watch.mjs`); `pnpm garmin-build` makes a release `.prg` to sideload, and
`IQ=1 pnpm garmin-build` the Store's `.iq`. All of them find the SDK through
`scripts/sdk.sh`; the README has the setup.
