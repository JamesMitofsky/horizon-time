# AGENTS.md — the App Store artwork

The two listings' screenshots, App Preview, wide pieces and copy, drawn
from source. Paths below are relative to `apps/app-store/`; what each set
is and why is in `README.md`.

- Every number on a frame comes from code the apps are held to:
  `@horizon-time/core` for readings, `apps/web/src/lib/sky.ts` (imported
  directly) for the sky, and `src/model.ts` for what HorizonTimeKit adds
  (`Daylight` phases, hour marks, the gutter's spacing). Never type a
  reading, a time or a colour into a frame. Compute it, so the artwork
  follows when the spec does.
- `src/ios.ts` draws the app's screens at the Swift's own metrics, and
  names the Swift view each one follows. A change to the app's look is a
  change here too: check the screen against the view, or a simulator
  capture, before re-rendering.
- Renders are committed: what's ready in `assets/`, what isn't in
  `still-unfinished-marketing-assets/`, whose README says not to use it.
  `src/frames.ts` names each one's path. They're PNGs with no alpha
  channel, as App Store Connect requires, which the repository's WebP
  check exempts in these two folders only. After changing a source, render
  (`pnpm app-store`) and commit the renders with it, so they never drift
  from the code. Nothing moves out of the unfinished folder until it's
  ready to be made public.
- Sizes come from App Store Connect's specifications, cited in `README.md`.
  When Apple adds a required display class, add its set in `src/frames.ts`.
  Sets lay out in proportion to the frame, so a new size is usually a line.
- The film is drawn frame by frame at 30 fps and piped to ffmpeg. Keep
  `html(t)` pure in `t`: no randomness or wall-clock reads, or the film
  flickers.
- Copy lives in `metadata.md`, with its length beside each field. Recount
  after any edit; App Store Connect counts keywords in bytes.
