# Sunful Timekeeping for Garmin

A watch face for Garmin's watches with round AMOLED screens, first made for
the Forerunner 965, that tells Horizon Time: `5:18`
large, `PS` (pastset) beside it, and beneath that, smaller and thinner, the
clock's time in 24 hours, `19:42`. The initials are the iOS app's: `PR`,
`TS`, `PS` and `TR` for pastrise, tilset, pastset and tilrise. A day runs
from one sunrise to the next, and the face counts from the crossing just
passed until the next is nearer, then down to that. A ring around the edge
fills in clockwise from six o'clock as the phase runs: dark as the day runs
from sunrise to sunset, then light as the night runs to sunrise, with the
sky showing through the part still to come. Awake, it all sits on the
website's sky for that moment and place: blue by day, warm round sunrise and
sunset, rose and violet through twilight, deep at night with stars, and its
clouds drifting across, two or more of them always in view.

It changes when Horizon Time does, on the minute counted from sunrise or
sunset rather than the clock's. Asleep, its always-on view keeps the
reading, the clock's time and the ring where they sit awake, dimmed to grey,
the ring's light and dark swapped,
and the reading can be up to a minute late.

It needs to know roughly where you are, and a watch face can't turn the GPS
on. It uses the watch's last GPS fix or the place of the weather your phone
last synced, whichever is newer, so after a flight it's right once either
catches up. To read a fixed place instead, type its coordinates into the
face's settings in the Connect IQ app on your phone. Until it has a place,
and past the polar circles on days the sun doesn't both rise and set, it
shows the clock's time alone.

## Watches

Every Garmin watch with a round AMOLED screen and Connect IQ 5 or later:
the Forerunner 165, 170, 265, 265S, 570, 70, 965 and 970, the Venu 2, 2S,
2 Plus, 3, 3S and 4, the vívoactive 5 and 6, the fēnix 8 (AMOLED and Pro),
fēnix 9 and 9 Pro, and fēnix E, the epix (Gen 2) and epix Pro, the
Instinct 3 AMOLED, the MARQ (Gen 2) and the D2 Mach 2 Pro, among the
models that share their screens. `scripts/devices.mjs` has the full list,
by Connect IQ product id, and why the rest are left out. The face is laid
out in proportion to each screen, from 360 to 466 pixels across.

## Setting up

1. Install Garmin's [SDK Manager](https://developer.garmin.com/connect-iq/sdk/),
   sign in, and download the latest SDK and the devices you'll run the face
   on: the Forerunner 965 is the scripts' default.
2. Make a developer key, once, and keep it: the Connect IQ Store only takes
   updates signed with the key that signed the first upload.

   ```bash
   mkdir -p ~/.garmin && cd ~/.garmin
   openssl genrsa -out developer_key.pem 4096
   openssl pkcs8 -topk8 -inform PEM -outform DER -in developer_key.pem -out developer_key.der -nocrypt
   ```

3. Run `pnpm install` at the repository root, for the scripts' Node
   dependencies.

The scripts find the SDK the SDK Manager made current, and the key at
`~/.garmin/developer_key.der`. Set `CIQ_SDK` or `GARMIN_DEVELOPER_KEY` to
use others.

## Scripts

All run from the repository root. Each is explained in a section below.

| Command              | What it does                                                 |
| -------------------- | ------------------------------------------------------------ |
| `pnpm garmin`        | Build, start the simulator and run the face in it            |
| `pnpm garmin-watch`  | The same, rebuilding on every save                           |
| `pnpm garmin-build`  | Release build for one watch, `build/HorizonTime-fr965.prg`   |
| `pnpm garmin-check`  | Check the port against the fixtures, under Node              |
| `pnpm garmin-test`   | Run the unit tests in the simulator                          |
| `pnpm garmin-clouds` | Trace the clouds again, after the site's cloud images change |
| `pnpm garmin-fonts`  | Make the fonts again, after a size or a screen changes       |

## Running

From the repository root:

```bash
pnpm garmin         # build, start the simulator, run the face
pnpm garmin-watch   # the same, again on every save
```

Both run on the Forerunner 965. Name another watch, by its product id in
`manifest.xml`, to run on it instead:

```bash
DEVICE=fr265s pnpm garmin
```

The simulator runs a compiled build, so it can't reload code in place;
`pnpm garmin-watch` rebuilds the face and loads it into the open simulator
each time a file under `source/` or `resources/` is saved.

The simulator has no GPS fix to give, so the face starts with the clock's
time alone: give it a place under File → Edit Persistent Storage → Edit
Application.Properties data, with `UseManualLocation` on. Settings → Low
Power Mode puts the face to sleep, into its always-on view. The simulator's build is
`build/HorizonTime-sim.prg`, so it never replaces the one for the watch.

## On the watch

```bash
pnpm garmin-build   # build/HorizonTime-fr965.prg, a release build for the 965
```

```bash
DEVICE=venu3s pnpm garmin-build   # build/HorizonTime-venu3s.prg, for a Venu 3S
```

A build carries only its watch's fonts, so copy the one named for yours.
Connect the watch by USB and copy it from `apps/garmin/build/` into the
watch's `GARMIN/APPS` folder. A Mac sees a Forerunner as an MTP device rather
than a disk, so it needs an MTP client such as
[OpenMTP](https://openmtp.ganeshrvel.com) to do that. Then choose Horizon
Time from the watch faces on the watch.

`IQ=1 pnpm garmin-build` also writes `build/HorizonTime.iq`, the package
the [Connect IQ Store](https://apps.garmin.com/apps/34d75b74-c910-4b70-a238-29a7450e07db)
takes, for every watch in `manifest.xml`. The
compiler warns that it scales the launcher icon for watches whose icons
aren't the 965's 65 pixels; that's expected.

## Testing

```bash
pnpm garmin-check   # the port against every fixture, under Node
pnpm garmin-test    # the Connect IQ unit tests, in the simulator
```

The face's Horizon Time is ported from `packages/horizon-time`, and its sky
from the website's (`apps/web/src/lib/sky.ts`), and both checks hold them to
`fixtures/horizon-time.json` and `fixtures/sky.json`, which those generate.
The first needs only Node and runs in CI; the second needs the SDK and runs
the port in Garmin's own VM. `AGENTS.md` has why there are two.

## Generated files

Two parts of the face are generated and committed. Never edit them by hand;
run their script again and commit what it writes.

```bash
pnpm garmin-clouds  # source/CloudShapes.mc, from apps/web/src/assets/sky
pnpm garmin-fonts   # resources-round-*/fonts/, from @fontsource/nunito
```

The clouds are outlines traced from the website's cloud images: trace them
again when those change. The fonts are Nunito, drawn as Connect IQ bitmap
fonts holding only the characters the face draws, one set for each screen:
make them again after changing a size, weight or character in
`scripts/fonts.mjs`, or a screen in `scripts/devices.mjs`.
