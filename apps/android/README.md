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
over the site's sky as it stands where you are. In the hour either side of a
sunrise or sunset it shows minutes and seconds.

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
./gradlew installDebug
```

## Testing

```bash
cd apps/android
./gradlew :horizontimekit:test
```

`horizontimekit` is Horizon Time in Kotlin, ported from
`packages/horizon-time` by way of the iOS app's Swift, and its tests check it
against `fixtures/horizon-time.json` and `fixtures/sky.json`, as the Swift's
do. It needs only a JDK. CI runs it, and builds the app, on Linux for every
pull request that touches the app or the fixtures.

## How the widget keeps time

The launcher runs the widget's time, not the app. Each count is a
`Chronometer`, a view Android lets a widget hold and ticks by itself, so it
stays right while the app is asleep, or not allowed to run at all. The app
only redraws what the launcher can't work out: the sky, every ten minutes, and
which sunrise or sunset to count from, when one passes or the nearer changes.

Android may deliver those redraws some minutes late. The time is still true
meanwhile: it goes on counting from the last sunset after the coming sunrise
is the nearer, or counts below zero (`−02:10 TS`) just after a sunset. If you
allow the app exact alarms (Settings → Widget on the dot), it turns over on
the dot.

Near a whole hour, or ten, where the figures change in number, and in the
hour either side of a crossing, the count shows its seconds. A `Chronometer`
can be cut short to hours and minutes only where that cut is sure to land in
the same place however late the next redraw is.
