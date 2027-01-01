# AGENTS.md — the site

Astro site with Svelte 5 islands, deployed to Vercel. Paths below are relative
to `apps/web/`; the repository's layout and checks are in the root `AGENTS.md`.

The site is Horizon Time in three pages: now (`/`) and the planner (`/plan`),
both static, plus an on-demand page for one shared moment (`/shared`) with its
preview image and calendar file (`/shared.png`, `/shared.ics`). Every other
page previews as Horizon Time now where the fetcher is, an image rendered on
demand (`/now.png`). Route paths live in `src/lib/routes.ts`.

The privacy policy (`/privacy-policy`) and the terms (`/terms-of-service`)
are the pages the App Store listings link to, and every page links to them
from its foot (`SiteFooter.astro`, rendered by `Base.astro`). They are plain
reading, set by `ProsePage.astro` and `ProseSection.astro`; the policy and the terms are noindex, and with every
other noindex page are left out of the sitemap (`UNLISTED_PATHS`). The policy
describes what the site and the apps actually do with what they learn, so a
change to that — a new permission, a new service, data sent anywhere new —
needs a new version of the policy, with a new effective date. `/info`
describes the standard as `@horizon-time/core` implements it, so a change to
the spec's labels is a change there too. It closes on Paragonday Systems' credit
(`ParagondayCredit.svelte`), the one page that carries it.

- The unlisted pages live under `/unlisted/` (`UNLISTED_PREFIX` in
  `src/lib/routes.ts`): noindex, out of the sitemap, linked from nowhere,
  and each its own document rather than a `SitePage`, under
  `src/pages/unlisted/`. A new one goes there too, with its path in
  `UNLISTED_PATHS`. `/home-base` and `/retreat` were at the root before, and
  redirect there for good (`UNLISTED_PAGE_REDIRECTS`), since their
  addresses were already handed out.
- `/unlisted/home-base` stands apart from the rest: its own document rather than a
  `SitePage`, with no nav, footer, page sky or words, only a card for each
  person by name (`HomeBaseCard.svelte`), with Horizon Time now where they
  are and a tiny glyph of where the sun is in their day, under the sky over
  them now. Every row of cards is full but the first, which takes what's
  left over, centered, so seven across three go 1, 3, 3. That sky is
  `src/lib/sky.ts`'s, painted into the card rather than behind the page,
  so a change to how the sky is drawn there (`Sky.svelte`) may want making
  here too. The glyph is `SunCircuit.svelte`, which the call service
  (apps/call) also draws, with `lib/sky.ts` and `lib/horizon-pair.ts`, in
  the panel of sky each person in a call is given: the package exports
  all three, and the panel copies `Sky.svelte`'s stars, so a
  change to them may want checking there. Under the cards, a scrubber
  (`HomeBaseScrubber.svelte`) moves every card together up to twelve hours
  either side of now, as an offset that keeps running with the clock; its
  glyph, Escape or a double-click bring it back to now. The people and
  their places are listed in the page itself.
- `/unlisted/retreat` stands apart the same way: one
  weekend's tentative schedule, written in Horizon Time in
  `src/data/retreat.ts`, laid out down the page along the sky over the house
  (`AgendaTimeline.svelte`, from `src/lib/agenda.ts`). A reading there
  counts from or to that day's own crossing, so `0:50 tilrise` on Sunday is
  before Sunday's sunrise; one that overruns its phase, or two stretches
  that overlap, fail the build. The sky down its ribbon is `src/lib/sky.ts`'s
  colour at each moment. Each card
  carries the weather forecast over its stretch, once the page is in the
  browser, from the National Weather Service's hourly forecast for the
  house (`src/lib/forecast.ts`). The site asks for it, on demand and cached
  at the edge for half an hour (`/api/retreat-forecast`), so the reader's
  browser asks only the site, and nothing about any reader goes to the
  service.
- `/unlisted/documents` floats a few documents as sheets of paper in the sky
  over the reader (`FloatingDocuments.svelte`, each sheet
  `DocumentSheet.svelte`), around a search that narrows them as the reader
  types (`src/lib/document-search.ts`: every word somewhere in a document's
  title, address or picture's description). The documents are listed in
  `src/data/documents.ts`, each a title, a link and a picture (WebP, in
  `src/assets/documents`); the page's build fails on a document missing its
  link or picture. A sheet is its picture, shown whole and shaped to it,
  with the title set small under it as a footnote; the sheets share one
  area, not one width. The sheets never open: each is one link, and opens
  in a new tab. They are scattered around the
  search, none covering another (`src/lib/floating-layout.ts`, dealt afresh
  on each search, but seeded by the documents' ids rather than at random, so
  the same documents land in the same places on every visit to a window the
  same size until one is added, removed or renamed), as large as the window lets every match
  stand apart; where even the smallest sheets can't all stand apart, they
  stack in a grid under the search that scrolls. Which of the two is decided
  for every document, not for the matches, so typing never moves the search
  between them. Its sky is the site's own, drawn by `Base.astro` as on every page; the
  page passes `bare`, which leaves out the nav, the footer and the music's
  switch, and so the music too.
- `src/components/` — `SitePage.astro` is the shell every page renders
  through, between the nav and the footer `Base.astro` puts on every page; `islands/` holds the now view, the converter and the pieces they
  use (the now view's place line), plus the converter's share button and the page's sky
  (`PageSky.svelte`). The planner reads its moment on one clock
  (`ZoneClock.svelte`), either side of which sets it. Its name opens the
  search for a city to plan in, which offers the reader's own location
  ahead of any match, and its date the calendar
  (`MonthCalendar.svelte`), each inside the card. Both its times are typed
  into fields drawn as segments (`LocalTimeField.svelte`,
  `HorizonTimeField.svelte`, sharing `src/lib/time-segments.ts`), not
  native time inputs, into which Firefox draws a clock button no CSS
  reaches. The converter owns the moment and which side set it last. Its
  shape before it mounts is `HorizonTimeConverterPending.svelte`, the clock
  drawn by `ZoneClock` itself with `pending`, its words that only the
  browser knows as bars (`TextPending.svelte`); a change to the converter's
  or the clock's layout wants making there too, or the page moves when the
  converter mounts. The clock is the reader's own place
  until they choose a city to plan in instead, for that visit only; where
  its place came from (the device, the IP's guess, a shared moment) is said
  in the clock's heading, never as coordinates under it. Cities
  are found by name (`CitySearch.svelte`) in `src/data/cities.json`, every
  place of 1,000 people or more from GeoNames, which `scripts/cities.ts`
  writes from the `all-the-cities` package (`pnpm --filter
@horizon-time/web cities`; never edit it by hand, and `pnpm check` fails
  when it's out of date). The file is fetched after the page has loaded
  (`src/lib/after-page-load.ts`), never before, and GeoNames' licence asks
  for the credit under the search.
- Navigation is client-side (Astro's `ClientRouter`, in `Base.astro`), so the
  sky stays up across pages. Every page has a sky, and names it to `SitePage`
  (`sky`): a moment known on the server (`/shared`), `"live"`, where its
  island hands the moment over with `drawLiveSky`
  (`src/lib/page-sky.svelte.ts`; `/` and `/plan`), or, by default, `"now"`:
  now where the reader is, which the sky finds itself (`PageSky.svelte`,
  with its own `ViewerLocation` that skips the zone map). A page leaves the
  sky out only by saying so, with `"none"`, which keeps the plain ground;
  none does today. A page whose sky
  is found in the browser (`"live"` or `"now"`) opens
  under a stand-in sky, rendered on the server as plain day and repainted
  before the first paint as a guess from the place a previous visit kept on
  the device (`src/lib/remembered-place.ts`), else from the reader's clock
  and zone (`src/lib/sky-guess.ts`, run inline from the head by way of the
  `?inline-script` Vite plugin in `src/integrations/inline-script.mjs`);
  the page's own sky eases in over it once the place is known. The swap
  that keeps the sky in place is `src/lib/page-swap.ts`. It also waits
  briefly for the new page's eagerly loaded pictures, so none comes in as
  its alt text, and for its islands' modules, so a `client:only` island
  mounts as the page comes in rather than leaving a hole a round trip or two
  long. Those modules are evaluated on the page being left, so an island's
  modules must do nothing at their top level that belongs to their own page.
  The pages the nav lists are loaded ahead, islands' modules and all, once
  the first page is in (`src/lib/page-warm.ts`, from `SiteNav.astro`), so
  following one has nothing left to wait on. A link to a file rather than a
  page says `data-astro-prefetch="false"`, or the router prefetches it on
  hover like a page. Each page's stylesheet is inlined and differs with its
  components, so the swap replaces it; a face declared there would be
  declared again, unloaded, on every such navigation, and every line of
  text, the nav's included, would blink. So every `@font-face` lives in
  `src/styles/fonts.css`, written into each page as a `<style>` of its own
  that is the same on every page, which the swap keeps.
- The nav (`SiteNav.astro`) is kept in place the same way, as a child of the
  body that `Base.astro` renders, so the pill marking the current page
  slides from page to page rather than being redrawn. It is sticky: a bar
  across the column at the top of a page, drawn in to a capsule once the
  page leaves its top. It lists the pages readers come for (now, the planner,
  the apps, what Horizon Time is, `/info`); the policies stay in the
  footer. The music's switch is kept the same way, in a round button fixed
  to the bottom-right corner (`SkyMusicToggle.svelte`, rendered by
  `Base.astro`).
- A live page's island is `client:only`, since its moment is the viewer's; its
  shape is rendered on the server as the island's `fallback` slot, so the
  page is laid out before any script and nothing moves when the island mounts.
  A page's head preloads what its first paint needs (fonts, the sky's grain,
  the location lookup); the zone lookup's map (`time-zone-at.ts`) is loaded
  on demand, and the shared link's parser (`horizon-moment.ts`) only by pages
  that read links, so neither gates a live page's first reading.
- `/apps` is the apps' page, little more than where to get them: the
  calendar, for iPhone and Android, under Mobile, and the Apple Watch app
  and the Garmin face under Watches, and the Chrome extension under
  Extensions, each as a badge (`BadgeRow.astro`,
  art in `src/assets/store-badges`), black for a light sky and white for a
  dark one, swapped by the `dark:` variant since the sky, not the system,
  sets the scheme. The Play badge downloads the Android app's release APK,
  `public/downloads/horizon-calendar.apk`, which `vercel.json` serves as
  `application/vnd.android.package-archive` to save, until the Play listing
  is public, when it should link to the listing's address from the app's
  package instead; to ship a new build, copy its APK over that file; the
  Garmin badge links to the face's Connect IQ Store listing, and the Apple
  Watch badge links nowhere until its store's address is known. The
  Chrome Web Store badge (`chrome-web-store.svg`) is Google's artwork, which
  has no dark version, set on a white badge of the others' size and drawn
  so under either sky; it links to the extension's Chrome Web Store
  listing. Under
  them, once there are any, the Apple Watch faces: Apple's own, set up with
  the watch app's complications, listed in
  `src/assets/watch-faces/watch-faces.json` beside their previews, with the
  faces themselves in `public/watch-faces`, which `vercel.json` serves as
  `application/vnd.apple.watchface` so Safari offers to add them
  (`src/lib/watch-faces.ts`). The iOS app offers the same files, and the
  root `scripts/check-watch-faces.mjs` holds the list to them;
  `apps/watch/README.md` says how to add one. The page was once two,
  `/ios-app` and `/apple-watch`, which redirect to it
  (`APP_PAGE_REDIRECTS` in `src/lib/routes.ts`), since the App Store
  listings and links already out in the world name them.
- `/info` also explains how the calendar shades its day, golden hour,
  twilight and night bands, written from the code (`packages/horizon-time`,
  suncalc beneath it, and the iOS app's `Daylight.swift`). Nothing checks
  the prose against them, so a change to any of those that changes what the
  page states changes the page too. The rest of how the app calculates the
  sun is kept in `docs/ai/sun-calculation.md`.
- `src/lib/` — shareable moments (`horizon-moment.ts`), their preview image and the current reading's
  (`horizon-moment-image.ts`) and calendar event
  (`horizon-moment-calendar.ts`), and the viewer's location
  (`viewer-location.svelte.ts`; on the server, `request-location.ts`).
- Horizon Time itself is `@horizon-time/core` (`packages/horizon-time`).
- Offsets are named against GMT — `GMT+9`, `GMT−3:30`, `GMT` — by
  `gmtOffsetName` (`src/lib/zoned-time.ts`), at the instant on screen since
  daylight saving moves them; never by `Intl`'s offset names, which say `UTC`
  in some locales. A zone that keeps no place's clock (`UTC`, `Etc/GMT+5`) is
  named by that offset too (`src/lib/time-zone-name.ts`). UTC is left only
  where a standard or API names the timescale itself: iCalendar's `Z` stamps,
  `Date.UTC`, `getTimezoneOffset`.
- `src/lib/music/` — the site's music, Kelp Procession, played by
  `hocket-player.js`, vendored whole from Hocket Walk's export (no edits,
  left out of Prettier; a new export replaces it). `arrangement.ts` makes the
  site's version from the decoded piece: slower, with more echo and reverb,
  and without the pulse. One player for the visit
  (`sky-music.svelte.ts`): on unless the reader turns it off with the
  hand-drawn switch in the corner (`SkyMusicToggle.svelte`, remembered on the device),
  which shows whether it can be heard rather than whether it is meant to,
  starting at their first gesture, since browsers allow audio no sooner, and
  fading in and out however it starts or stops. It
  follows the moment the sky is drawn for (`PageSky.svelte`, which hands it
  over through `SitePageSky.svelte`, the sky with the music), and
  `sunset-song.ts` thins it to its drone over the 15 minutes before sunset
  and fills it back in over the 15 after.
- The call service (`apps/call`) draws its pages in this site's document,
  sky and design, imported from here as `@horizon-time/web` (the `exports`
  in `package.json`): `src/layouts/Shell.astro`, the document `Base.astro`
  is built on (the head that guesses the sky, the faces, the body with the
  sky behind the content, and slots for the rest); `PageSky.svelte`, which
  carries no music, `SitePageSky.svelte` adding it for the site;
  `ShareButton.svelte`; `src/styles/global.css`, whose `paper` utility is
  the frosted surface of the nav, the music's switch and the call's
  panels, and whose `button-press` is how every button, the call's
  included, moves: colours easing, a little give under a press, a thin
  icon growing in as it's swapped; the favicon; and `src/integrations/` (the inline-script plugin
  and the browser floor). Those files, and everything they import, use
  relative imports rather than `@/`, which is this tsconfig's alias and
  doesn't resolve in a file built there. A change to any of them changes
  the call too, so the call's CI runs on changes here.
- `src/dev/` — pages injected only under `astro dev`
  (`src/integrations/dev-tools.mjs`).
- `src/lib/sky.ts` is also the specification for the iOS widget's sky:
  `scripts/sky-fixtures.ts` writes `fixtures/sky.json` from it
  (`pnpm fixtures`), and `pnpm check` fails when that's out of date. The
  iOS and Android widgets draw the images in `src/assets/sky` too, so
  renaming one breaks their builds.
- Raster images must be `.webp`; the root `scripts/check-webp-images.mjs`
  gates it.
