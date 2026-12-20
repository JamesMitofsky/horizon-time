# Horizon Time & Calendar for Android

Your calendar, one day or one week at a time, where a day runs from the
middle of one night to the middle of the next and its hours are read against
the horizon. The gutter reads Horizon Time (`3:00 PR` for pastrise, `1:00 TS`
for tilset, …) with the clock time beneath, and each event shows its start
both ways, its Horizon reading with its flipside. A week lays its seven days
side by side, each shaded by its own daylight. A calendar picker, in
Settings, chooses which calendars appear, and remembers.

It's the iOS app (`apps/ios`) for Android. It only reads your calendars, and
only uses your approximate location, to know where the sun rises.

Its widget shows Horizon Time now, with its flipside beneath in smaller type,
over the site's sky as it stands where you are. A second widget, Horizon
Wave, draws the day and night as a wave through the horizon on black, with a
mark where the sun crosses it and a dot for now.

## Horizon Clock

A second app, built beside this one (`clock/`) and installed on its own,
turns a tablet on a stand into a Horizon Time clock: the reading large, its
flipside beneath, and the sun's cycle as a wave through the horizon above
them. It's drawn in greys for reflective monochrome screens such as the
Daylight DC-1's: black on white by day, dim grey on black by night, or
either always. It asks only for approximate location, and where the tablet
can't find itself the place can be typed in.

Choose it as the screen saver (Settings → Display → Screen saver, Horizon
Time) to have it whenever the tablet sits on its charger, or open it from
the app or a long press on its icon to keep it on until you leave.

```bash
./gradlew :clock:installDebug
```

To preview a moment, place and face from a computer:

```bash
adb shell am start -n com.ordinaryshapes.horizonclock/.ClockActivity \
  --es lat 45.76 --es lon 4.84 --es time 2026-12-08T16:30:00Z --es face night
```

## Which devices

Android 10 (API 29) or later, built against Android 17 (API 37), the newest
platform. The two are separate settings: `compileSdk` and `targetSdk` decide
which APIs the app can call and how the newest Android treats it, and
`minSdk` the oldest Android it installs on. Android 10 is the floor because
it's where the platform's dark theme, scoped location permission, and the
java.time and ICU formatting the app relies on all arrive without
compatibility libraries. Anything newer sits behind a version check, as the
fused location provider (Android 12) and `getCurrentLocation` (Android 11) do.

## Building

Needs a JDK (17 or later), and the Android SDK with platform 37, which
Android Studio installs. Open `apps/android` in Android Studio, or from the
command line generate the Gradle wrapper once and commit it:

```bash
cd apps/android
gradle wrapper
```

Then:

```bash
./gradlew :app:installDebug
```

## Testing

```bash
cd apps/android
./gradlew :horizontimekit:test
```

`horizontimekit` is Horizon Time in Kotlin, ported from
`packages/horizon-time` by way of the iOS app's Swift, and its tests check it
against `fixtures/horizon-time.json` and `fixtures/sky.json`, as the Swift's
do. It needs only a JDK. CI runs it, and builds both apps, on Linux for every
pull request that touches them or the fixtures.

## Widgets on the minute

A widget's reading changes on its own minute, counted from or to a crossing
rather than the clock's. Android redraws widgets only when an app asks, so the
app sets an alarm for each change. Android 12 and later deliver an inexact
alarm when it suits the system, up to most of a minute late; if you allow the
app exact alarms (Settings → Widgets on the minute), the widgets change on
the dot.
