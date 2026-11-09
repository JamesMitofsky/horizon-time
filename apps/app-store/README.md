# App Store artwork

Everything the two App Store listings need, drawn from source:
screenshots for iPhone, iPad and Apple Watch, the App Preview film, wide
pieces for the product page and events, and the store copy
([`metadata.md`](metadata.md)).

Nothing in the artwork is made up. Each frame is a moment of one real day,
30 September 2026 in Lyon (the place the apps' own previews use), and every
reading, crossing, sky and shaded band on it is computed by the code the
apps are held to: Horizon Time from `@horizon-time/core`, the sky from the
site's `sky.ts`, and the timeline's phases and gutter as HorizonTimeKit
works them out. The app on each screen shows the moment its sky does.

## The sets

**Sun Cycle**, the default. The gallery is the day. Each screenshot is a
window of it, with no words but the clock and the reading at its head: the
sun's real path through that day runs across the tops of all of them
unbroken, with the sun where it stands in each, and the app below it shows
that same moment.

The sky behind them is one sky across the whole gallery, worked out point
by point (`fieldAt` in `src/sky.ts`). Under everything is the colour of the
gallery's own clock, softened over the hours either side and bent by height
in the frame, so the colours follow the arch of the sun's path: a dome of
day round noon, with the warm band curving up over it into its corners.
Over it, each frame's sun lights the sky round where it's drawn, in the
site's colours for a sun that high, with a halo of its own. So the light
comes from the suns, a low sun's glow carries over into the next
screenshot, and the colour runs on across every gap. Each part of the day
has one frame, so swiped through, it runs sunrise to sunrise:

| #   | Moment             | Shows                                  |
| --- | ------------------ | -------------------------------------- |
| 1   | 07:52, sunrise     | The day view                           |
| 2   | 13:38, day         | The day view, a loupe on midday's turn |
| 3   | 18:52, golden hour | The week                               |
| 4   | 20:02, twilight    | The widgets                            |
| 5   | 00:45, night       | The Lock Screen                        |
| 6   | 06:50, dawn        | The day view, Dark Mode                |

The iPad set is the same day in five windows, and the Apple Watch set the
face itself through five moments, sunrise to night, with nothing round it,
as App Store Connect asks of watch screenshots. What each frame is for, in
words, is the store copy's job (`metadata.md`).

**Almanac**, the alternate, is for running against Sun Cycle as a product
page optimisation treatment. It sets the app's screens as the plates of an
almanac, on warm paper with figure captions, and gives the four words
dictionary entries. It explains what Sun Cycle shows.

Two more directions were explored and left as one sample frame each, in
`assets/directions/`. **Instrument** is a dark technical sheet with the sun's
path as a polar chart of the sky. **Horizon** draws one line across the
middle of every frame and sinks the phone below it as the sun sets. Both are
striking alone, but they carry the app less well across a whole gallery.

## Sizes

From App Store Connect's
[screenshot](https://developer.apple.com/help/app-store-connect/reference/screenshot-specifications)
and
[app preview](https://developer.apple.com/help/app-store-connect/reference/app-preview-specifications)
specifications:

| Output, in `assets/`             | Pixels      | Why                                                                      |
| -------------------------------- | ----------- | ------------------------------------------------------------------------ |
| `*/iphone-6.9/`                  | 1320 × 2868 | Dynamic Island (large) display                                           |
| `*/iphone-6.3/`                  | 1206 × 2622 | Dynamic Island (medium), the size App Store Connect requires             |
| `sun-cycle/ipad-13/`             | 2064 × 2752 | 13" iPad, required since the app runs on iPad (`TARGETED_DEVICE_FAMILY`) |
| `sun-cycle/watch-ultra/`         | 422 × 514   | Apple Watch Ultra 3, for the watch app's own record                      |
| `sun-cycle/wide/header-21x9`     | 3840 × 1646 | Creative assets: the product page header                                 |
| `sun-cycle/wide/search-3x2`      | 1920 × 1280 | Creative assets: the search card                                         |
| `sun-cycle/wide/event-card-16x9` | 1920 × 1080 | An in-app event's card                                                   |

The App Preview, 886 × 1920 (every Face ID and Dynamic Island class; 30 s,
30 fps, H.264 at 11 Mbps, stereo AAC), is **not ready and not to be used**.
It's kept in `still-unfinished-marketing-assets/`, whose README says what's
left to do: its sky and captions are behind the screenshots'.

Smaller iPhone classes are scaled down from these by App Store Connect.
Every PNG is written without an alpha channel, which App Store Connect
refuses, and as PNG rather than WebP, which App Store Connect doesn't take:
the repository's WebP check exempts these two folders for that reason.

## Rendering

```bash
pnpm install
pnpm app-store                 # every still, into assets/
pnpm app-store iphone-6.9      # only paths containing this
pnpm app-store app-preview --video   # the film, into still-unfinished-marketing-assets/, about four minutes
```

It needs Playwright's Chromium (`pnpm exec playwright install chromium` in
this directory, once) and, for the film, ffmpeg (`brew install ffmpeg`).
The renders are committed, so a change to the artwork shows up as a change
to review: render after changing the sources, and commit the two together.
`out/` (ignored) holds only the page it draws on and a small WebP of every
still in `out/preview/` for looking through.

## How it's built

- `src/model.ts`: readings, phases, gutter lines and the sample calendar,
  from the spec.
- `src/sky.ts`: the site's sky drawn into any box, still or drifting.
- `src/ios.ts`: the screens, at the Swift's own metrics: day, week,
  widgets, Lock Screen, StandBy, the watch face. SF Pro is stood in for by
  Inter, and New York by Source Serif.
- `src/compose.ts`: the device shells, the type, and the sun's path that
  crosses the gallery.
- `src/sets/`: Sun Cycle, Almanac and the samples, the film, the wide pieces.
- `src/frames.ts`: every output, by path and size.
- `scripts/render.ts`: bundles `src/stage.ts` with esbuild, draws each frame
  in Chromium, and captures it.

## Before uploading

The screens are faithful drawings of the app, not captures of it. They
follow its Swift view for view, but SF Pro and New York are Apple's and
aren't drawn here, so letterforms differ slightly. Apple asks that
screenshots show the app in use and that previews be captured from it
(guidelines 2.3.3 and 2.3.4). To be certain, capture the screens from the
simulator and compare:

```bash
xcrun simctl location booted set 45.76,4.84
xcrun simctl status_bar booted override --time 07:52 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3
xcrun simctl io booted screenshot day.png
```

The status bar override changes only what the bar says: the simulator keeps
the Mac's clock, so the app shows the readings of the moment it's captured.
Compare layout, type and colour, not the numbers. If a capture disagrees
with its drawing, the drawing is wrong, so fix `src/ios.ts` rather than the
capture.
