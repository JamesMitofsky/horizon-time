# AGENTS.md

A monorepo for Horizon Time. Package manager is **pnpm**, as a workspace rooted
here; each project has its own `AGENTS.md` with what's specific to it.

- `apps/web/` — the site: Astro with Svelte 5 islands, deployed to Vercel with
  `apps/web` as the project's Root Directory.
- `apps/ios/` — Horizon Time & Calendar, the iOS app: SwiftUI, built from
  an XcodeGen spec. Its Horizon Time is a Swift port tested against the
  fixtures below; the site skips deploying for commits that only touch it.
- `apps/watch/` — Horizon Time for Apple Watch, a watch-only app with
  complications: SwiftUI and WidgetKit, built from an XcodeGen spec, for
  watchOS 10 and later. Apple allows no third-party watch faces, so the
  app is the face full-screen and the complications carry it onto Apple's.
  It reads Horizon Time from the iOS app's HorizonTimeKit and draws the iOS
  widget's sky, so it has no port of its own. The site skips deploying for
  commits that only touch it.
- `apps/android/` — Horizon Time & Calendar for Android, the iOS app ported
  to Kotlin and Jetpack Compose, with a Home Screen widget whose time the
  launcher runs itself, built with Gradle. Its
  Horizon Time (`horizontimekit`, a plain JVM library) is another port
  tested against the fixtures below, and its widget draws the site's sky,
  from the site's own images. The site skips deploying for commits that only
  touch it.
- `apps/garmin/` — Horizon Time for Garmin, a Connect IQ watch face in
  Monkey C for Garmin's round AMOLED watches, first made for the
  Forerunner 965. Its Horizon Time is another
  port tested against the fixtures below: under Node in CI, since Garmin's
  SDK can't run there, and in Garmin's simulator by hand. The site skips
  deploying for commits that only touch it, too.
- `apps/watchy/` — Horizon Time for Watchy, the open-source e-paper watch:
  ESP32 firmware in C++, built with PlatformIO. Its Horizon Time is another
  port tested against the fixtures below, on a computer rather than the
  watch. The site skips deploying for commits that only touch it.
- `apps/chrome/` — Horizon Time for Google Calendar, a Chrome extension
  (Manifest V3) that draws Horizon Time down the left of Calendar's day and
  week views in place of its hours, and enters, reads and keeps events to
  the sun in it through Calendar's API. It bundles `@horizon-time/core`
  itself with esbuild, so it has no port, and its icons are rendered from
  the site's favicon at build time. The site skips deploying for commits
  that only touch it.
- `apps/call/` — a browser video call for up to 12 people, separate from
  Horizon Time: a Cloudflare Worker with Durable Objects for sign-in,
  rooms and signaling, Cloudflare Realtime's SFU for media, and a static
  Astro site with Svelte the Worker serves. Its pages are drawn in the
  site's document, under its sky and in its design, imported from the
  site's source (`@horizon-time/web`), so its CI runs on the site's changes
  too. Its specification is in `apps/call/docs/`. The site skips deploying
  for commits that only touch it.
- `apps/app-store/` — the App Store artwork for both listings: screenshots
  for iPhone, iPad and Apple Watch, the App Preview film, and the store
  copy (`metadata.md`). HTML drawn from the spec and the site's sky, rendered
  by Playwright (`pnpm app-store`) into `apps/app-store/assets/`, committed
  as PNGs since App Store Connect takes no WebP. The App Preview is a draft,
  kept apart in `apps/app-store/still-unfinished-marketing-assets/`, and not
  to be used. The site skips deploying for commits that only touch it.
- `packages/horizon-time/` — Horizon Time itself (`@horizon-time/core`), the
  specification every implementation follows. The site imports it as source.
- `fixtures/horizon-time.json` — golden cases generated from that package
  (`pnpm fixtures`) for other implementations to test against. Never edit it
  by hand. `pnpm check` fails when it's out of date, so a change to the spec
  forces a fixture update, which in turn fails any port that hasn't followed.
  `fixtures/sun-tether.json` does the same for keeping events to the sun
  (`@horizon-time/core/sun-tether`), which the iOS kit ports.
  `fixtures/sky.json` does the same for the site's sky, which the iOS
  widget, the Android widget and the watch face port. Its check compares the values rather than the file's text,
  allowing the few ulps by which platform libms differ, so a file generated
  on a Mac passes on Linux and only a change to the spec fails it.
- `scripts/` — checks that hold across the whole repository, run by
  `pnpm check`: raster images are WebP, and the Apple Watch faces the site
  and the iOS app share match their files.
- `.github/workflows/ios.yml` — the Swift tests on Linux for changes to the
  app or the fixtures, and macOS builds of the iOS app and the watch app,
  started by hand.
- `.github/workflows/garmin.yml` — the watch face's port against the
  fixtures, for changes to the face or the fixtures.
- `.github/workflows/watchy.yml` — the Watchy firmware's port against the
  fixtures, and a build for each hardware revision, for changes to the
  firmware or the fixtures.
- `.github/workflows/chrome.yml` — the extension's tests, type check and
  build, and its end-to-end test in Chromium, for changes to it, the spec
  or the favicon its icons come from.
- `.github/workflows/call.yml` — the call service's tests, type check and
  build, its Worker against a fake SFU, and its client in Chromium, for
  changes to it.
- `.github/workflows/site.yml` — Horizon Time's tests and type check, the
  fixtures, and the site's type check (`astro check` and `svelte-check`,
  which Vercel's build doesn't run), for changes to the site, the spec or
  the fixtures.
- `.github/workflows/android.yml` — the Android app's port against the
  fixtures, and a build of the app, on Linux, for changes to the app, the
  site's sky images or the fixtures.

Tooling that spans projects lives at the root: Prettier, Husky, `.nvmrc`, the
lockfile, and `tsconfig.base.json`, the strictness every TypeScript project
extends (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`
and the rest): an index read can be `undefined`, and an optional property
can't be handed one unless it says so. Data from outside the program (JSON,
storage, a message, a stored event, an API's answer) is checked into its type
where it comes in, not cast to it, with a Zod schema. Browser and Worker code
imports `zod/mini`, which tree-shakes to a few kilobytes where `zod` brings
the whole library (the extension's unminified bundles grew by about 800 KB
with it); the site's server routes and scripts use `zod`. A schema is either
the type's source (`z.infer`) or annotated with the type it checks
(`z.ZodMiniType<T>`), so the two can't drift. Root scripts (`pnpm dev`, `pnpm build`, …) forward to the site.

Repo invariants are enforced by scripts in `scripts/`, wired into
`.husky/pre-commit` and `pnpm build`. If one fails, fix the code — don't edit the
script to make the error go away unless the rule itself is genuinely wrong.
