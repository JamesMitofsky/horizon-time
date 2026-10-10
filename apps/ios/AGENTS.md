# AGENTS.md — the iOS app

SwiftUI, iOS 17+, bundle ID `com.ordinaryshapes.horizoncalendar`. Paths below are
relative to `apps/ios/`.

- `project.yml` — XcodeGen spec. The `.xcodeproj` is generated and ignored,
  so add files on disk and never edit a project file.
- `HorizonTimeKit/` — a local Swift package with no dependency beyond
  Foundation, so `swift test` runs it on Linux:
  - `SunCalc.swift` and `HorizonTime.swift` port
    `packages/horizon-time/src/horizon-time.ts`, which is the specification.
    Change the TypeScript first, run `pnpm fixtures`, then make the Swift
    follow until its tests pass against `fixtures/horizon-time.json`. Keep the
    port's arithmetic in whole Unix milliseconds and its operation order as
    the JavaScript writes it.
  - `Day.swift` is a page of the calendar: a sun cycle, or midnight to
    midnight where the sun doesn't cross the horizon. Its timeline opens an
    hour before sunrise, or an hour before an earlier morning event, and
    ends where the next page's opens, so pages meet without overlapping.
    Its window reaches further up into the night before, to its middle or
    at least four hours above sunrise; that stretch is still the page
    before's. `DayFrame` is what every page actually lays out: the least
    span, at a fixed offset from each date's mean solar midnight, that holds
    a year of windows. Pages' frames are exactly a day apart, so the
    vertical position of a time of day doesn't change as the user pages
    between days (across a daylight-saving change, clock labels shift by
    the hour instead). All pages sit in one vertical scroll view for that
    reason, with each page's header pinned over its timeline.
  - `Daylight.swift` cuts time into day, golden hour (6° above the horizon
    down to the crossing), twilight (the crossing down to the end of
    nautical twilight, -12°) and night, at Horizon Time's own crossings and
    `getTimes`' golden-hour and nautical angles, which the timeline tints
    each its own colour.
  - `TimelineLayout.swift` places overlapping events in columns, and
    `HiddenCalendars.swift` is the persisted calendar picker state.
- `HorizonCalendar/` — the app: `CalendarStore` (EventKit, read-only),
  `LocationModel` (CoreLocation, reduced accuracy), and the views.
- `scripts/build-ipa.sh` — archives with the team in `project.yml` and, with
  `UPLOAD=1`, uploads to App Store Connect. `Info.plist` declares no
  non-exempt encryption; revisit that if the app adds networking or crypto.
- App icons are PNG, which the repository's webp check exempts for asset
  catalogs only.
