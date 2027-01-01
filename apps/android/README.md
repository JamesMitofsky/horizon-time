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
Android Studio installs. Open `apps/android` in Android Studio, or build and
install onto the device `adb devices` lists:

```bash
cd apps/android
./gradlew installDebug
```

## Installing on a TCL Flip 2

The TCL Flip 2 (T408DL, and the 4058 models) runs Android 11, above the
app's floor, but TCL's firmware refuses every APK install, `adb install`
included, unless the read-only property `ro.vendor.tct.endurance` is `true`.
Only a rooted boot image can set it, so the phone needs its bootloader
unlocked and Magisk installed first, which formats it.

1. Root it with the patched boot image from
   [neutronscott/flip2](https://github.com/neutronscott/flip2/wiki), whose
   wiki has the current steps: put the phone in fastboot (`mtk-bootseq.py`
   on a Mac or Linux), then

   ```bash
   fastboot flashing unlock
   fastboot flash boot neutron.img
   fastboot reboot
   ```

   then dial `*#*#217703#*#*`, open Magisk, let it install fully and reboot.
   If installs fail later, Magisk hasn't started yet: reboot again.

2. Dial `*#*#DEBUG#*#*` to turn on ADB, plug it in, and accept the prompt.
3. Install the app:

   ```bash
   ./gradlew installDebug
   ```

4. The outer screen draws over other apps, so allow that from the computer:

   ```bash
   adb shell appops set com.ordinaryshapes.horizoncalendar SYSTEM_ALERT_WINDOW allow
   ```

5. Open the app, allow calendars and location, and turn on Settings → Outer
   Cover Screen.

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
