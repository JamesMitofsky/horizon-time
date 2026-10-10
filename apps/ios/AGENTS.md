# AGENTS.md — the iOS app

SwiftUI for iPhone and iPad (iOS 17+) and the Mac (macOS 14+), bundle ID
`com.ordinaryshapes.horizoncalendar` on all three. Paths below are relative to
`apps/ios/`.

The Mac app is native SwiftUI on AppKit, not Mac Catalyst: each target lists
both platforms in `supportedDestinations`, and the code is shared, with
`#if os(macOS)` / `#if os(iOS)` only where an API is one platform's. Before
reaching for UIKit or an iOS-only modifier (`topBarLeading`,
`navigationBarTitleDisplayMode`, `UIImage`), check it's on macOS, or keep it
behind `#if os(iOS)`; the macOS CI job builds both to catch it. Name extensions
on EventKit types so they can't collide with what AppKit adds: `EKCalendar`
has its own `color` on the Mac, hence `displayColor`.

- `project.yml` — XcodeGen spec. The `.xcodeproj` is generated and ignored,
  so add files on disk and never edit a project file. The Mac's sandbox,
  hardened runtime and resource access are build settings conditioned on
  `[sdk=macosx*]`, which Xcode turns into entitlements when it signs, so the
  iOS build is untouched by them.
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
  - `TimelineLayout.swift` places overlapping events in columns, and
    `HiddenCalendars.swift` is the persisted calendar picker state.
  - `Sky.swift` ports the site's sky, `apps/web/src/lib/sky.ts`, which is
    its specification, with the sun's position it needs added to
    `SunCalc.swift`. Change the TypeScript first, run `pnpm fixtures`, and
    make the Swift pass against `fixtures/sky.json`.
  - `SavedPlace.swift` keeps the last place in the App Group's defaults
    (`group.com.ordinaryshapes.horizoncalendar`), where the app and the
    widget both read it.
- `HorizonCalendar/` — the app: `CalendarStore` (EventKit, read-only),
  `LocationModel` (CoreLocation, reduced accuracy), and the views.
  `DayCommands` is the Go menu and its shortcuts (⌘T, ⌘←, ⌘→), which the
  day screen in front drives through a focused value. `EventDetail` is
  EventKitUI's event view on iOS and a SwiftUI view of its own on the Mac,
  which has no EventKitUI.
- `HorizonTimeWidget/` — the widget extension: Horizon Time over the site's
  sky on the Home Screen, in StandBy and on the Mac's desktop, and in the
  system's tint on the Lock Screen, whose sizes are iOS's alone. Its timeline has an entry at each change of the reading. It
  takes its own location fix where the person allows widgets their location
  (`NSWidgetWantsLocation`), and otherwise the app's saved place; the app
  reloads it when the place moves. The sky's images are the site's, copied
  in from `apps/web/src/assets/sky` by `project.yml`.
- `scripts/run-simulator.sh` (`pnpm ios`) — regenerates the project, builds
  it with `xcodebuild` and replaces the app on a simulator with the new build,
  so what runs is always this checkout, whole. `scripts/run-mac.sh`
  (`pnpm mac`) does the same for the Mac app on this Mac.
- `scripts/build-ipa.sh` — archives with the team in `project.yml` and, with
  `UPLOAD=1`, uploads to App Store Connect; `PLATFORM=macOS` archives the Mac
  app as a `.pkg` instead. `Info.plist` declares no non-exempt encryption;
  revisit that if the app adds networking or crypto.
- App icons are PNG, which the repository's webp check exempts for asset
  catalogs only. The Mac's (`icon_*.png`) are the iOS icon's art on the Mac's
  rounded square (824 of 1024 points, corner radius 185.4, with a soft drop
  shadow), at each size the Mac asks for; draw them again when it changes.
