# AGENTS.md — the Chrome extension

Horizon Time for Google Calendar, a Manifest V3 extension that draws Horizon
Time down the left of Google Calendar's day and week views as Calendar's
hours: each Horizon Time line with its clock time beneath, as the iOS app's
gutter reads, over Calendar's own hour labels. Paths
below are relative to `apps/chrome/`; the repository's layout and checks are
in the root `AGENTS.md`.

**No copy.** The extension says nothing it doesn't have to: no
explanations, tooltips, hints, status sentences or footers, in the column
on Calendar or on the options page. What's on screen is Horizon Time itself
(readings, the crossings' names and the labels' initials), the options
page's headings naming each setting (`Place`, `Calendar's time zone`), the
one subtitle under Place saying how often it updates (built from
`REFRESH_MINUTES`, so it can't drift from the alarm), the controls, with
the fewest words that name them (`Set place`, `Locate`), and the browser's
own error text. Don't add
copy, even to explain something; if a control can't be understood without
a sentence, change the control. Explanations belong in these docs and the
README, not in the extension.

It has no port of Horizon Time: it bundles `@horizon-time/core`, the
specification itself, as the site does, so it needs no fixtures.

- `src/gutter.ts` — what the column says and where, with no DOM: the iOS
  and Android calendars' gutter (`DayTimeline` there). Each sunrise and
  sunset by name, and the whole hours between them counted from the nearer
  crossing, `3:00 PR`, from `hourMarks`, the kits' `SunCycle.hourMarks`;
  `shownLines` drops whichever crowds its neighbour, as `shownLines` does in
  the iOS app. A change to the apps' gutter is a change here too.
- `src/zoned.ts` — Calendar lays its grid out by the clock, so a line's
  height is its wall-clock time in Calendar's zone, not hours since
  midnight: on a day daylight saving shortens, sunrise sits an hour lower
  than the elapsed time would put it. The zone is the browser's unless the
  options page names Calendar's own, which its settings can set apart.
- `src/content.ts` — the content script on `calendar.google.com`.
  Calendar's markup is undocumented and its class names generated, so it
  relies on nothing but `[role="main"]`, the timed grid's day columns
  (`[role="gridcell"][data-datekey]`, each a whole day of hours tall, which
  tells them from the all-day row's and the month view's), their
  `[role="columnheader"]`s, and whichever ancestor scrolls. `data-datekey`
  packs the date as `(year − 1970) << 9 | month << 5 | day`, as the other
  extensions that read it agree. The column is drawn over Calendar's own
  hour labels, on the background behind the grid, so Horizon Time is the
  time Calendar reads in and the clock is the small line beneath each
  label; Calendar's labels are covered, never removed. Where they're
  narrower than the column needs, it makes up the difference by padding
  the outermost element holding the grid, keeping the padding only where
  the columns then moved by exactly that much with their headers and
  nothing spilled out; elsewhere it gives the padding back and draws
  nothing. The column is drawn outside Calendar's tree, fixed over that
  room, so Calendar's rendering never removes it, and it is moved with the
  grid on every scroll. Keep both rules: verify any layout change made to
  Calendar's page, and read Calendar's DOM, never write into it beyond that
  one padding. Calendar's grid lines stay on the clock's hours, so the
  marks fall between them. In a week the gutter reads today, or the first
  day, as the iOS week does.
- `src/background.ts` — the service worker. It keeps the device's place
  current, asking every `REFRESH_MINUTES` through an offscreen document
  (`src/offscreen.ts`), since workers have no `navigator.geolocation`. Chrome
  may clear alarms on restart, so the worker recreates the alarm whenever it
  starts and finds it gone; creating it unconditionally would restart its
  period each time the worker wakes. Where Chrome can't give a place, the
  last one stays. There's no typed place: the place is always the device's.
  It opens the options page for the action
  and for the column's "Set place".
- `src/options.html`, `src/options.ts` — the reading there now, the place
  (found by Locate, with how often it updates beneath its heading), and
  Calendar's zone, whose first entry, the browser's zone, means following
  the browser. Settings live in `chrome.storage.local`,
  never `sync`, since one of them is where the person is, and the place is
  rounded to two decimals, about a kilometre, as the apps keep it. The
  site's privacy policy describes all of this (`/privacy-policy`, "In
  Chrome" and "Google Calendar in Chrome"), so a new permission, a new
  host, or anything read from Calendar beyond its days and their layout is
  a new version of the policy.
- `src/manifest.json` — the manifest, without a version: the build writes
  this package's into it. Its permissions are `storage`, `geolocation`,
  `offscreen` and `alarms`, and it runs on Calendar alone.
- `scripts/build.mjs` (`pnpm --filter @horizon-time/chrome build`) —
  bundles every script with esbuild into `dist/` as IIFEs, since content
  scripts can't be modules, and renders the icons from the site's favicon
  (`apps/web/public/favicon.svg`): Chrome wants PNG, which the repository
  keeps out. `--zip` (`package`) also zips `dist/` for the Chrome Web Store
  into `build/`.
- `test/gutter.test.ts` (`test`) — the model under Node, including that
  every mark is what `horizonTime` reads at its instant, as the kits test.
- `test/e2e.mjs` (`test:e2e`) — the built extension in Chromium through
  Playwright, against `test/mock-calendar.mjs` served at
  calendar.google.com: a page with only the markup the script relies on,
  in two layouts (padding the view makes room, or it can't and a layer
  inside must). It can't check Google's real page, which needs an
  account; after a change to `content.ts`, load `dist/` unpacked and look
  at Calendar's day and week views, light and dark. If Calendar's markup
  moves under it, change the mock to match what Calendar now does before
  changing the script.
