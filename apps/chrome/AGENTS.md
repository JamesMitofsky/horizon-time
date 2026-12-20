# AGENTS.md — the Chrome extension

Paragonday, a Manifest V3 extension that draws Horizon
Time down the left of Google Calendar's day and week views as Calendar's
hours: each Horizon Time line with its clock time beneath, as the iOS app's
gutter reads, over Calendar's own hour labels. Behind the grid it tints each
day by its light and rules its sunrise and sunset, and it reads the moment
under the pointer. Events are entered and read in Horizon Time too, with
the clock beneath: Alt-drag on the grid draws one out and opens the event
sheet, a card beside Calendar's popover reads an event's ends and opens the
sheet on it, and an event can be kept to the sun, as the iOS app keeps
them. Paths
below are relative to `apps/chrome/`; the repository's layout and checks are
in the root `AGENTS.md`.

**No copy.** The extension says nothing it doesn't have to: no
explanations, tooltips, hints, status sentences or footers, in the column
on Calendar or on the options page. What's on screen is Horizon Time itself
(readings and their flipsides, the crossings' names and the labels'
initials), the clock beneath it, the headings naming each setting or field
(`Place`, `Calendar's time zone`; the sheet's `Starts`, `Ends`, `Tied to`,
`Repeats`, and the ties' own names, as the iOS sheet has them), the one
subtitle under Place saying how often it updates (built from
`REFRESH_MINUTES`, so it can't drift from the alarm), the controls, with
the fewest words that name them (`Set place`, `Locate`, `Time zone`,
`Settings`, `Connect`, `Edit`, `Save`, `Cancel`, `Delete`, `This event`,
`This and following`), and the browser's own error text. Don't add
copy, even to explain something; if a control can't be understood without
a sentence, change the control. Explanations belong in these docs and the
README, not in the extension.

It has no port of Horizon Time: it bundles `@horizon-time/core`, the
specification itself, as the site does, so it needs no fixtures. That
includes keeping events to the sun (`@horizon-time/core/sun-tether`), which
the iOS kit ports against `fixtures/sun-tether.json`, so an anchor written
here means the same instant there, and each day's light
(`daylightZones`).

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
  one padding. In a week the gutter reads today, or the first day, as the
  iOS week does. Each day's light, crossings and Horizon Time hours
  (`src/columns.ts`, the iOS `DayTimeline`'s tints) are drawn in a second
  layer behind the grid, blended so Calendar's own grid and events show
  through, and the pointer's reading in a tag at its height against the
  day's inner right edge, clear of the gutter's labels and never catching
  the pointer; while a button is held it moves just outside the day, as the
  chip Calendar drags out fills the day's width and the tag would cover its
  times, and it's gone while one of Calendar's dialogs is open (its quick
  editor, an event's popover), found as the card finds them. Each day's
  hours are the marks the gutter would label on it (`shownLines` over its
  `gutterDay`), so today's fall on the labels. They replace Calendar's
  clock-hour lines, which `content.css` hides while that layer shows and
  only then: Calendar draws them as the `::after` of each of 24 rows in an
  `aria-hidden` strip, the first child of the timed grid's `[role="row"]`,
  which is another assumption about its markup, matched by that structure
  in a stylesheet rule rather than by writing to Calendar's tree. If
  Calendar's clock lines show through again, start there. When the
  extension is reloaded, updated or turned off, Chrome leaves the script
  running in open tabs but cut off from it, where every message and
  storage call throws; the script notices before its next frame or
  question to the worker (`extensionAlive`), and `retire` takes down all
  it drew, gives the padding back and ends its listeners, so Calendar is
  left as it was until the tab is reloaded. Anything new it listens to
  takes `life.signal`.
- `src/chip-times.ts` — the times on each event chip, Calendar's own and
  a draft's as it's dragged out, covered by the same times in Horizon Time:
  labels in a fixed layer of their own outside Calendar's tree, on the
  chip's colours and in its type, never over a `[role="dialog"]`. A chip is
  any text on the page reading as clock times (`1:15 – 3:15pm`,
  `13:15 – 15:15`), in the nearest absolutely placed element holding it,
  over a day column; text that isn't shown is skipped. The whole page is
  searched because Calendar draws a chip being dragged out in a layer of
  its own off the body, outside `[role="main"]`, and moves it into the grid
  only when the drag ends. The minutes come
  from the text, the hour from whichever of its possible hours lies nearest
  where the chip is drawn, so a pixel's error never moves a time. That
  Calendar writes the times as text in the chip is an assumption about its
  markup; a chip whose times can't be read keeps Calendar's.
- `src/now-line.ts` — Calendar's red current-time rule, which is the one
  thing on the page that says what zone Calendar's clock is in: where it
  sits more than `AGREEMENT_MS` away from where the chosen zone would put
  now, the column draws nothing and shows `Time zone`, and the options page
  marks the zone and lists those that agree first. It's found as a red
  element at most 4 px tall, at least half a column wide, inside today's
  column, which is an assumption about Calendar's markup like the others.
- `src/sheet.ts`, `src/sheet-model.ts`, `src/sheet.css` — the event sheet,
  in a shadow root outside Calendar's tree. Each end is a date on
  Calendar's clock and a reading on it (`resolveEnd`, over the clock day
  with core's `instantFromHorizonTimeWithin`, rounded so the minutes it
  reads survive Calendar dropping the milliseconds), with the clock
  beneath; where the sun doesn't cross on a date, the end is a clock time.
  Alt-drag (`content.ts`) snaps both ends with `snapToSun` and draws a block
  in the sky layer, never in Calendar's grid. In a build without an OAuth
  client the sheet has no `Tied to`, and `Save` opens Calendar's own editor
  filled in (`editorUrl`, whose parameters Google doesn't document).
- `src/card.ts`, `src/event-ids.ts` — the card beside Calendar's popover.
  The event is the chip last clicked, whose `data-eventid` is base64 of
  `<event id> <calendar id>` (with `@m`, `@g` and `@v` shorthands), as
  Calendar's `eid` links are; the popover is the `[role="dialog"]` that
  follows the click. Both are assumptions about Calendar's markup, not yet
  checked against a real page. The times come from the API, never from
  where the chip is drawn.
- `src/api.ts` — Google Calendar's API, from the service worker, with
  Chrome's `identity` token: one retry with a fresh token on a 401, and
  backing off on rate limits. The scope is `calendar.events.owned`, the
  narrowest that can write, which Google counts as sensitive, so a
  published build needs its OAuth consent screen verified.
- `src/calendar.ts`, `src/tethers.ts` — the worker's side of the sheet,
  card and keeper (`handle`), and the decisions underneath with no network.
  A tie is kept in the event's private extended properties (`TETHER_KEY`,
  `ANCHOR_KEY`, and `PLACED_KEY` on an occurrence), so it follows the
  person to every browser they sign in to; the iOS app keeps its own ties
  where EventKit can't see these, so neither sees the other's. The keeper
  runs every `KEEP_MINUTES`, on start and after a save, and does what the
  iOS `SunTetherKeeper` does: a one-time event moved to another date at
  the same time is moved to the sun there, one given a new time is tied
  afresh there, and a repeat's occurrences are placed for
  `KEEP_AHEAD_DAYS`, leaving any the person moved or changed alone
  (`held`). "This and following" on a repeat splits it as Calendar does,
  ending the old series a second before.
- `src/badge.ts`, `src/popup.html`, `src/popup.ts` — the reading on the
  toolbar button, short enough for a badge, coloured by day or night and
  updated by an alarm at its next change, and the popup under it, with the
  flipside and clock.
- `src/background.ts` — the service worker. It keeps the device's place
  current, asking every `REFRESH_MINUTES` through an offscreen document
  (`src/offscreen.ts`), since workers have no `navigator.geolocation`. Chrome
  may clear alarms on restart, so the worker recreates the alarm whenever it
  starts and finds it gone; creating it unconditionally would restart its
  period each time the worker wakes. Where Chrome can't give a place, the
  last one stays. There's no typed place: the place is always the device's.
  It opens the options page for the column's "Set place", keeps the
  badge, runs the keeper, and answers the sheet's and card's requests
  (`type: "calendar"`), since only it holds the token.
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
  `offscreen` and `alarms`, and it runs on Calendar alone. A build given an
  OAuth client adds `identity`, the client with its scope, and the key
  that keeps the extension's ID the one the client was registered for.
- `scripts/build.mjs` (`pnpm --filter @horizon-time/chrome build`) —
  bundles every script with esbuild into `dist/` as IIFEs, since content
  scripts can't be modules, and renders the icons from `src/icon.svg`,
  Paragonday's mark on a tile of its teal: Chrome wants PNG, which the
  repository keeps out. `--zip` (`package`) also zips `dist/` for the Chrome Web Store
  into `build/`. `HORIZON_OAUTH_CLIENT_ID` and `HORIZON_EXTENSION_KEY`,
  given together, build in Calendar's API (the README says how to get
  them); `--out` builds somewhere other than `dist/`.
- Paragonday's brand, on what the extension draws for itself (the popup,
  options page, sheet, card and Alt-drag draft): its teal `#118080` for
  readings and the main control, `#111111` text on off-white `#f9fafb`,
  slate `#b7cad2` lines, and purple `#6f3fcf` for the sheet's focus; the
  options page heads with the lockup (`src/paragonday-systems-lockup.svg`,
  the brand file unchanged). The type is Plantin MT Pro Light, Gitan Latin
  Medium for headings and controls (and the whole sheet, which is all
  fields), and GLC Plantin for readings, named
  first in each stack but not bundled, since the brand's licences cover its
  site only; each stack falls back to faces with lining figures. What's
  drawn into Calendar's grid (the column, chips, tag) keeps Calendar's type
  and colours, and the sky keeps Horizon Time's tints, shared with the apps.
- `test/*.test.ts` (`test`) — the models under Node: the gutter, including
  that every mark is what `horizonTime` reads at its instant, as the kits
  test; each day's light, the pointer's reading, the now line and the
  badge; and the sheet's ends, the ties and the keeper's decisions.
- `test/e2e.mjs` (`test:e2e`) — the built extension in Chromium through
  Playwright, against `test/mock-calendar.mjs` served at
  calendar.google.com: a page with only the markup the script relies on,
  in two layouts (padding the view makes room, or it can't and a layer
  inside must), with event chips and a popover where a check needs them.
  It builds the extension itself, into a temporary directory, against
  `test/fake-calendar-api.mjs`, a fake of the endpoints the worker calls
  that keeps events and expands repeats as Google does, with a fixed token
  in place of Chrome's sign-in; so the sheet, card and keeper run as built
  but for where their requests go. It can't check Google's real page or
  API, which need an account; after a change to `content.ts`, load `dist/` unpacked and look
  at Calendar's day and week views, light and dark. If Calendar's markup
  moves under it, change the mock to match what Calendar now does before
  changing the script.
