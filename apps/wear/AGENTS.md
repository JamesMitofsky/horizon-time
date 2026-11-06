# AGENTS.md — the Wear OS app and face

Horizon Time for Wear OS, Google's watch platform, which Samsung's Galaxy
Watches and Google's Pixel Watches run: a Kotlin app with complications, and
a watch face in Watch Face Format, built with Gradle, for Wear OS 6 (API 36)
and later. Paths below are relative to `apps/wear/`; the repository's layout
and checks are in the root `AGENTS.md`.

Every Wear OS face has had to be in Watch Face Format since January 2026:
XML and resources the system draws, with no code at all, and nothing in it
knows where the sun is. So the face is split as the Apple Watch's
complications are: the app works everything out and serves it as
complications, and the face only draws them, in slots locked to the app's
data sources. Nothing in the face may compute Horizon Time, and nothing in
the app may assume the face is the only one showing its complications: any
face can take them.

- `core/` — Horizon Time and the sky in plain Kotlin, no Android, so its
  tests run on any JVM. `SunCalc.kt`, `HorizonTime.kt` and `Sky.kt` port
  `packages/horizon-time/src/horizon-time.ts` and `apps/web/src/lib/sky.ts`,
  which are the specification, formula for formula after the Swift port
  (`apps/ios/HorizonTimeKit`), whose names they keep. Change the TypeScript
  first, run `pnpm fixtures`, then make these follow until `pnpm wear-check`
  passes. Every function of a double is `StrictMath`'s: it's fdlibm, which
  V8's `Math` is ported from, so readings match the fixtures to the
  millisecond with nothing to tolerate, and the tests hold them to that, as
  the Garmin check does. `kotlin.math` is `java.lang.Math`, whose intrinsics
  can differ by an ulp; don't use it there. The sky is allowed the Swift
  port's margin, since V8's `hypot` and `pow` aren't fdlibm's. Instants are
  Unix milliseconds: Doubles inside the arithmetic, truncated wherever a JS
  `Date` would be, and Longs at the API's edges.
- `app/` — the app, `com.ordinaryshapes.horizontime`, an id that never
  changes and that the face names its data sources by.
  - `complications/` — three data sources. `ReadingDataSource` and
    `FlipsideDataSource` each answer with a timeline that has an entry at
    every instant its reading's text changes (`HorizonTime.changesAt`), up
    to an hour ahead: the system asks at most every five minutes, and later
    with the watch asleep, so the timeline is what keeps the reading to the
    minute. As a ranged value, for the face, the value is the phase's
    progress and the colours are the ring's, then the ink's, which the face
    reads by index; as short or long text, for any other face, the reading
    alone. Every colour in the ramp must have some alpha: the face reads it
    as text, and `#0` spoils the whole ramp, so nothing draws.
    `SkyDataSource` is a photo of the sky, painted small (a complication
    crosses to the system in one Binder transaction, about a megabyte) and
    scaled up by the face; the sky moves slowly enough for the system's five
    minutes. Its manifest names the type by its old name, `LARGE_IMAGE`: the
    system reads `PHOTO_IMAGE` there as no type and never binds it.
  - `SkyPainter.kt` paints the sky as the iOS widget's `SkyBackground.swift`
    does, from the site's own images: the build copies
    `apps/web/src/assets/sky/*.webp` into generated drawables (`skyImages`
    in `app/build.gradle.kts`), so the site's files stay the only copy.
  - `LocationFinder.kt` takes an approximate fix while the app is open and
    saves it to a JSON file (`PlaceStore.kt`), reloading the complications
    when it moves. A complication is served in the background, and location
    there needs the background permission, which only Settings grants and
    Play asks a reason for, so the complications read the place the app last
    found, as the Apple Watch's do. Tapping any of them opens the app, and
    opening it asks the complications to refresh. It asks the cheap way
    first (phone, Wi-Fi), then the watch's own GPS; with approximate access
    alone the emulator gives neither, so on an emulator write a place with
    `run-as` into the debug app's `files/place.json` instead.
  - `Face.kt` draws the face's design in the app, from the same `Moment`,
    `Ink`, `Ring` and `TextArea` (`Style.kt`) the complications use.
- `face/` — the face, `com.ordinaryshapes.horizontime.watchfacepush.face`:
  `res/raw/watchface.xml`, Watch Face Format 4, which needs Wear OS 6. Its
  layout follows `Style.kt` by hand: keep them in step. Its module applies
  no Kotlin (`enableKotlin = false`) and its manifest says `hasCode="false"`.
  The id's `.watchfacepush.` is there so Watch Face Push, which installs a
  face from an app, stays possible; that route would also need the APK
  stripped of the R classes AGP still compiles into a `classes.dex`.
- `scripts/run-device.sh` (`pnpm wear`) builds both, installs them on the
  device adb has, sets the face and opens the app.

## Checking it

`pnpm wear-check` (`./gradlew :core:test`) runs the port against the
fixtures, plus the ties at crossings and midpoints, and `changesAt`, that
they never land on. The `Wear OS` workflow runs it and builds both APKs on
Linux. Nothing checks the face's XML or runs either APK in CI: install them
with `pnpm wear` on an emulator (a Wear OS 6 image, Large Round) or a watch
after changing anything in `app/` or `face/`, and read `adb logcat` for
`DWF:` lines, the system's face renderer, which logs each slot's data
(`WearComplicationProvider`) and anything it can't parse, and
`WearServices`, which logs providers it won't bind. Look at it awake by day
and by night, and asleep (`adb shell input keyevent KEYCODE_SLEEP`), where
Play allows no more than 15% of its pixels lit.
