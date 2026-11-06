# Horizon Time for Wear OS

Horizon Time on your wrist, on a Galaxy Watch or a Pixel Watch: how long
since or until the sun crosses the horizon where you are, `4:30 pastrise`,
with its flipside beneath, `7:11 tilset`, over the site's sky as it stands
where you are, with a ring round the edge that fills through the day in
black, then through the night in white. With your wrist down it dims to
grey on black.

It comes as two parts:

- **The face**, Horizon Time, in the watch's face picker.
- **The app**, which works out the readings and the sky for the face, and
  offers them as complications to any other face too. Open it once to let
  it use your location, then now and then when you travel: the face reads
  the place the app last found. Tapping the face opens it.

It only uses your approximate location, to know where the sun rises, and
never sends it anywhere.

## Which watches

Wear OS 6 or later, which is every Galaxy Watch from the Watch4 (2021) on,
and every Pixel Watch. The face is Watch Face Format 4, which Wear OS 6
brought.

## Building

Needs JDK 17 and the Android SDK (Android Studio installs both). From the
repository root:

```bash
pnpm wear-check     # the port's tests against the fixtures
pnpm wear           # build, install on the connected watch or emulator, set the face, open the app
```

or open `apps/wear` in Android Studio.

To try it without a watch, make a Wear OS emulator in Android Studio's
Device Manager (a Wear OS 6 image, Large Round), start it, and run
`pnpm wear`. Its location can be set from the emulator's Extended Controls.
