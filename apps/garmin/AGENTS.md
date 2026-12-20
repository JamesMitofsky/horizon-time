# AGENTS.md — the Garmin watch face

Sunful Timekeeping for Garmin, a Connect IQ watch face in Monkey C for Garmin's
watches with round AMOLED screens, first made for the Forerunner 965 and
laid out in proportion on the rest. Paths below are relative to
`apps/garmin/`; the repository's layout and checks are in the root
`AGENTS.md`.

The face shows the reading large, its label's initials beside it (`PR`,
`TS`, `PS`, `TR`, as the iOS app's gutter has them), and the clock's time,
24-hour, beneath that in thinner ink. Around the edge, a ring fills in
clockwise from six as the phase under way runs: black from sunrise to
sunset, white from sunset to sunrise, starting again empty at each crossing
(`source/PhaseRing.mc`). What the phase has yet to run isn't drawn, so the
sky shows through it. Its black and white are its own, not the ink, which
turns in mid-twilight. Awake, all of
it sits on the site's sky for the moment and place: its glow, its stars
and its clouds. It leaves out the flipside, which the port still computes
and the checks still test.

- `scripts/devices.mjs` — the watches the face is made for, every one with
  a round AMOLED screen and Connect IQ 5 or later, and each one's screen
  (360, 390, 416, 454 or 466 pixels across), from the SDK's device files;
  and why MIP, rectangular and semi-octagonal screens and the Instinct
  Crossover's real hands are left out. `manifest.xml` lists the same
  watches, which `pnpm garmin-check` holds it to. A watch with one of those
  screens needs only its line in each; a new size needs `pnpm garmin-fonts`
  as well, and the clouds' check passes on it or the size waits. Its
  application id is the face's identity on the watch and in the Store, so
  it never changes.
- Everything is laid out from the screen's width: the ring a fortieth of
  it, the gap under the reading and the fonts scaled from the 965's, the
  stars' places and the clouds' sizes, rows and drift in percentages of
  it. Only the stars' sizes stay in pixels. Keep it so: a new pixel
  constant in the layout is the 965's, and scales by
  `width / REFERENCE_WIDTH` as `GAP` does.
- `monkey.jungle` builds the face from `source/` and `resources/`, and, as
  the SDK's `default.jungle` adds for each watch, its screen's
  `resources-round-<w>x<h>/`; `test.jungle` adds `test/` and the generated
  `build/fixtures/`, so no test code reaches the watch.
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
- `source/Sky.mc`, with `SunCalc.position`, ports `apps/web/src/lib/sky.ts`
  the same way, and the Swift port's `Sky.swift` beside it: the sky's
  colour, glow and scheme from the sun's place, the site's stars and its
  clouds. Change the TypeScript first, run `pnpm fixtures`, then make it
  follow until `pnpm garmin-check` passes against `fixtures/sky.json`.
- `source/SkyPainter.mc` draws a `Sky.Scene` awake: the glow as rings of
  colour into a bitmap a quarter the screen's size, one ring for each run
  of a colour, smoothed up into a screen-sized one with `drawBitmap2`,
  repainted only for a new scene (a minute apart), the
  first of the site's stars, and the clouds drifting by the clock's seconds
  where `source/CloudDrift.mc` has them, each a filled outline traced from
  the site's image. Watch faces can't
  animate, so nothing in it moves faster than a second's step reads.
  Everything still is laid out once, in `layout`, and the clouds' polygons
  are only slid sideways in place each second, and moved to a new row in
  place when a pass begins, so a second's redraw makes no new objects.
  `source/CloudShapes.mc` holds those outlines, generated from
  `apps/web/src/assets/sky/` by `scripts/cloud-shapes.mjs`
  (`pnpm garmin-clouds`): never edit it by hand, and run that again when
  the site's cloud images change.
- `source/CloudDrift.mc` is the face's own, not a port: when and where its
  clouds cross, so that at least two are always at least half in view,
  which the site's loops (`Sky.Cloud.left`) can't promise a screen driven
  by the clock. It keeps the site's four clouds' images, sizes, opacities
  and speeds, adds a fifth, and has each make its passes every 660 s,
  staggered, each pass on a row hashed from its number: mostly above or
  below the reading and the clock's time, now and then behind them.
  `pnpm garmin-check` holds it to that promise on each round screen the
  face is made for, with ten seconds to spare, whatever rows the passes take; change a row,
  a cloud, an offset or the cycle only until it passes. Laying the reading
  out anew may need its rows moved with it.
- `source/Paint.mc` — every draw's colour. `setStroke` and `setFill`, which
  alone carry alpha, outlast the draw they were set for and override
  `setColor`, so every draw sets its colour through `Paint.use`.
- `source/HorizonTimeView.mc` — the face. Awake, it redraws every second
  over the sky, in the site's ink: black under a sky pale enough for dark
  text, white after, its colours that ink composited over the sky behind
  the reading. With no place, it's white on black. It writes no words:
  with no reading to show, for want of a place or on a day the sun doesn't
  both rise and set, it shows the clock's time alone, where it always sits,
  awake and asleep. Keep the face free of copy. Asleep with always-on
  display, the screen is
  `requiresBurnInProtection`: no more than a tenth of its pixels lit and
  none for over three minutes. There the face keeps the reading (smaller),
  the clock's time and the ring where they sit awake, so nothing jumps as
  the screen sleeps and wakes, all grey on black (the ring's tones swapped, lit
  where it's dark awake: by day the part run, by night the part still to
  run), with every other row of the screen blanked (in one draw, a
  pixel-wide column of the rows stretched across the screen) and the
  rows swapped each minute so no pixel is lit two minutes running. Nothing
  moves, so that striping alone keeps it within the rules; anything added
  asleep must stay under it and keep the lit total under a tenth. A face asleep is redrawn
  only on the clock's minute, so there a reading can be up to a minute
  late. Keep any change to the asleep view within those rules.
- The view keeps what it can between redraws: the reading until its
  `changesAt` or a new pair of crossings (`Clock.bracket` hands back the
  same array while its pair holds), the ink until a new scene, the clock's
  text until its minute. `Clock` keeps its list of crossings until one of
  its three days changes.
- `source/Place.mc` — where the watch is, looked up twice a day, at 4:00
  and 16:00 by the watch's clock, and otherwise only with no place yet or
  after settings change; a lookup that falls due awake waits for the face
  to sleep, up to an hour, so waking the screen never waits on one. A face
  can't turn the GPS on, so
  it takes coordinates typed into its settings when they're switched on,
  otherwise the newer of the last GPS fix and the synced weather's place,
  otherwise the last place either gave, from storage. It writes storage
  only when the place moves.
- `resources-round-<w>x<h>/fonts/` — the face's fonts, one set for each
  screen: Nunito, rounded, the site's Mulish's sibling, as Connect IQ
  bitmap fonts (BMFont), each holding only the characters it draws (digits
  and the reading's initials), at the 965's size scaled by the screen's
  width. `scripts/fonts.mjs` (`pnpm garmin-fonts`) writes them from
  `@fontsource/nunito`: never edit them by hand, and run it again when the
  sizes, weights or characters in it, or a screen in `scripts/devices.mjs`,
  change. A font's line is its glyphs' ink,
  so the face lays out what it draws. The script lays the face out as the
  view does on each screen and fails unless the widest reading, awake and
  asleep, and the clock's time fit inside the ring with 16 of the 965's
  pixels to spare, scaled. Change the layout in `HorizonTimeView.onLayout`,
  `ReadingLine.place` or `PhaseRing.layout` and change its copy there too.
- `resources/` — strings (the face's name and its settings' labels, both
  shown on the phone, not on the face), the settings (a place to type in),
  and the
  launcher icon, the site's favicon mark (`apps/web/public/favicon.svg`)
  without its dark-mode style. Keep the two in step.

## Checking the port

Two checks, because Garmin's SDK downloads only behind a Garmin account and
its tests need its simulator, so neither runs in CI:

- `scripts/check-port.mjs` (`pnpm garmin-check`, and CI) runs
  `SunCalc.mc`, `HorizonTime.mc`, `Sky.mc` and `CloudDrift.mc` themselves
  under Node, translated to JavaScript: the first three against every
  fixture, Horizon Time to the millisecond (V8's `Math` is the fdlibm the
  fixtures were written with, and instants are whole milliseconds, so there
  is nothing to tolerate), plus the ties at crossings and phase midpoints the
  fixtures never land on, and the sky exactly but where `Sky.mc` notes
  otherwise (Toybox has no `tanh` or `hypot`) and for the few ulps by which
  V8's `Math` differs between the machine that wrote `fixtures/sky.json` and
  the one checking it, the margin the fixtures' own check allows; the last
  against its promise, measuring the clouds' outlines (`CloudShapes.mc`)
  against each round screen. It also holds `manifest.xml`'s watches to
  `scripts/devices.mjs`, and checks each of their screens has its fonts.
  It emulates Monkey C's numbers: integers run as
  BigInts, Doubles as numbers, and
  mixing them without `toDouble()`/`toLong()` throws, so a conversion the
  watch would make silently fails here with its line.
- `scripts/test-simulator.sh` (`pnpm garmin-test`) runs the Connect IQ unit
  tests in `test/` in the simulator, against a sample of the fixtures that
  `scripts/fixture-tests.mjs` writes into `build/fixtures/` on each run,
  within two milliseconds as the Swift port allows, and the sky within a
  step of 255 a colour channel. It's what proves the port compiles and
  that Garmin's VM handles its numbers as the Node check assumes. Run it
  after changing any of the four files.

The Node check reads only the Monkey C those four files are written in. Keep
to it there, or extend the translator in step:

- No Float literals: every decimal is a Double (`1.0d`), every integer
  either a Number or a Long (`60000l`), and conversions are explicit.
  Bitwise operators (`& | ^ << >>`) are on integers alone.
- Code lives in modules, and classes inside a module. Members are reached
  through `self`, and a module's members from a class inside it through the
  module's name (`HorizonTime.MINUTE_MS`), never bare.
- No module-level `var`, no dictionaries, symbols, `has`, `instanceof`,
  inheritance or annotations, and no `Toybox` module but `Math` and `Lang`'s
  `toLong`, `toNumber`, `toDouble`, `format`, `size` and `add`. Anything
  else belongs in the files the check doesn't read: the view, the painters
  and `Place.mc`.

## Running it

`pnpm garmin` builds this checkout and runs it in the simulator, on the
965 or the watch `DEVICE` names (`DEVICE=fr265s pnpm garmin`), into
`build/HorizonTime-sim.prg`, and `pnpm garmin-watch` does so again on every
save (`scripts/watch.mjs`); `pnpm garmin-build` makes a release `.prg` for
one watch to sideload, `build/HorizonTime-<device>.prg`, and
`IQ=1 pnpm garmin-build` the Store's `.iq`, for every watch. All of them
find the SDK and the device through `scripts/sdk.sh`; the README has the
setup. A change to the layout is worth a look in the simulator on the
smallest screen (`fr265s`) and the largest (`fenix9pro51mm`) as well as the 965.
