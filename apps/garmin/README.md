# Horizon Time for Garmin

A watch face for the Forerunner 965 that tells Horizon Time: `5:18`
large, `ps` (pastset) beside it, and beneath that, smaller and thinner, the
clock's time in 24 hours, `19:42`. The initials are the iOS app's, in
lowercase: `pr`, `ts`, `ps` and `tr` for pastrise, tilset, pastset and
tilrise. A day runs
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
face's settings in the Connect IQ app on your phone. Past the polar circles,
on days the sun doesn't both rise and set, it says so instead of reading.

## Setting up

1. Install Garmin's [SDK Manager](https://developer.garmin.com/connect-iq/sdk/),
   sign in, and download the latest SDK and the Forerunner 965 device.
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

| Command              | What it does                                                  |
| -------------------- | ------------------------------------------------------------- |
| `pnpm garmin`        | Build, start the simulator and run the face in it             |
| `pnpm garmin-watch`  | The same, rebuilding on every save                            |
| `pnpm garmin-build`  | Release build for the watch, `build/HorizonTime.prg`          |
| `pnpm garmin-check`  | Check the port against the fixtures, under Node               |
| `pnpm garmin-test`   | Run the unit tests in the simulator                           |
| `pnpm garmin-clouds` | Trace the clouds again, after the site's cloud images change  |
| `pnpm garmin-fonts`  | Make the fonts again, after their sizes or the strings change |

## Running

From the repository root:

```bash
pnpm garmin         # build, start the simulator, run the face
pnpm garmin-watch   # the same, again on every save
```

The simulator runs a compiled build, so it can't reload code in place;
`pnpm garmin-watch` rebuilds the face and loads it into the open simulator
each time a file under `source/` or `resources/` is saved.

The simulator has no GPS fix to give, so the face starts at "no location":
give it a place under File → Edit Persistent Storage → Edit
Application.Properties data, with `UseManualLocation` on. Settings → Low
Power Mode puts the face to sleep, into its always-on view. The simulator's build is
`build/HorizonTime-sim.prg`, so it never replaces the one for the watch.

## On the watch

```bash
pnpm garmin-build   # build/HorizonTime.prg, a release build for the watch
```

Connect the watch by USB and copy `apps/garmin/build/HorizonTime.prg` into
its `GARMIN/APPS` folder. A Mac sees a Forerunner as an MTP device rather
than a disk, so it needs an MTP client such as
[OpenMTP](https://openmtp.ganeshrvel.com) to do that. Then choose Horizon
Time from the watch faces on the watch.

`IQ=1 pnpm garmin-build` also writes `build/HorizonTime.iq`, the package
the Connect IQ Store takes.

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
pnpm garmin-fonts   # resources/fonts/, from @fontsource/nunito
```

The clouds are outlines traced from the website's cloud images: trace them
again when those change. The fonts are Nunito, drawn as Connect IQ bitmap
fonts holding only the characters the face draws: make them again after
changing a size or weight in `scripts/fonts.mjs` or any text in
`resources/strings/strings.xml`.
