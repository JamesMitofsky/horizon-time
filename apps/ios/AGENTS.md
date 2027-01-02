# AGENTS.md — the iOS app

SwiftUI, iOS 18+ built with the iOS 27 SDK (Xcode 27), bundle ID
`com.ordinaryshapes.horizoncalendar`. The deployment target and the SDK are
separate: raise the SDK with each Xcode, and the target only to drop devices
on purpose (the README's Which devices says why). Paths below are
relative to `apps/ios/`.

- `project.yml` — XcodeGen spec. The `.xcodeproj` is generated and ignored,
  so add files on disk and never edit a project file.
- `HorizonTimeKit/` — a local Swift package with no dependency beyond
  Foundation, so `swift test` runs it on Linux. The watch app
  (`apps/watch`) is built on it too, so it supports watchOS 10, and a change
  to its API is a change to both apps:
  - `SunCalc.swift` and `HorizonTime.swift` port
    `packages/horizon-time/src/horizon-time.ts`, which is the specification.
    Change the TypeScript first, run `pnpm fixtures`, then make the Swift
    follow until its tests pass against `fixtures/horizon-time.json`. Keep the
    port's arithmetic in whole Unix milliseconds and its operation order as
    the JavaScript writes it. `HorizonTime.flipside` ports `horizonFlipside`,
    the standard's other half of the pair, which the widgets show beneath
    the reading; the fixtures hold it beside each reading.
  - `Day.swift` is a page of the calendar: a sun cycle, or midnight to
    midnight where the sun doesn't cross the horizon. Its timeline runs
    from the middle of the night before (where readings turn from pastset
    to tilrise) to the middle of the next, about 24 hours, so pages meet
    without overlapping, the calendar turns over in the dark, and no page
    reaches the next morning's twilight. Keep it that way: a page shows one
    day, not the start of the next. `DayFrame` is what every page actually
    lays out: the least span, at a fixed offset from each page's anchor and
    to quarter hours, that holds a year of timelines. `DayAlignment` picks
    the anchor, and the app always aligns by UTC: each date's mean solar
    midnight, so the frame is little more than a day and pages' frames are
    exactly a day apart: the vertical position of a time of day doesn't
    change as the user pages between days (across a daylight-saving change,
    clock labels shift by the hour instead). The kit's other alignment, by
    Horizon Time, anchors on each page's sunrise, so sunrise holds still and
    the clock moves, and the frame is longer by however far sunrise moves
    through the year; nothing in the app offers it. All pages sit in one vertical scroll view for that
    reason, under a bar naming the day in view and its daylight. The screen
    draws that bar itself (`CalendarBar`) in place of the navigation bar,
    whose fixed height can't hold a large name with a line beneath.
    A week (`WeekPager.swift`, chosen from the bar's menu with Day, as
    `CalendarSpan`) is the same pager with a page of seven columns, from the
    calendar's first weekday (`Week.swift`): each column is a day's
    timeline over that day's own frame, so the alignment holds across them,
    beside one gutter that reads today, or the week's first day. Its header
    naming the days stays pinned by a visual effect, not by state, so
    scrolling lays nothing out again. `TimelinePages` holds both pagers'
    scroll views and pinch, and `TimelineColumn` draws a timeline for both.
    Pinching that scroll view changes how tall an hour is, about the time
    under the fingers, from three quarters of the unpinched height, which
    keeps every hour's label (or the whole frame on screen, where that's
    taller), to a few points a minute;
    the app's own defaults keep the height between launches. A pinch lays
    every page out again each frame, so the timeline draws from a model
    (`DayTimeline.Model`) built once per day, place and set of events
    (`TimelineModelCache`), and
    nothing on that path runs solar maths, formats a date, or reads from
    EventKit: keep it that way. The scroll view is placed by offset
    (`ScrollPosition`), never by scrolling to an anchor view.
    Going back to today slides a single page however far away it is, so
    today seems always to sit beside the page in view: the page beside
    stands in for it while it slides in, and the pager is then set down on
    today's own page, which looks the same (`PagerPosition`).
  - `Daylight.swift` cuts time into day, golden hour (6° above the horizon
    down to the crossing), twilight (the crossing down to the end of
    nautical twilight, -12°) and night, at Horizon Time's own crossings and
    `getTimes`' golden-hour and nautical angles. The timeline gives each
    phase a band a step in lightness from the one before, in the device's
    appearance (`DayTimeline.tint`): all light under dark text in Light
    Mode, darkening from day to night, and all dark under light text in
    Dark Mode, lightening from a near-black day to a grey-blue night.
    The site's `/info` page explains these bands and how they're cut
    (`apps/web/src/pages/info.astro`), so keep it in step with any change
    to how they're worked out.
  - `SunPhase.swift` is the daytime or nighttime an instant falls in, and
    how far through it is: the widgets' ring and wave, and the watch face's
    ring, are drawn through it.
  - `TimelineLayout.swift` places overlapping events in columns, and
    `HiddenCalendars.swift` is the persisted calendar picker state.
  - `Sky.swift` ports the site's sky, `apps/web/src/lib/sky.ts`, which is
    its specification, with the sun's position it needs added to
    `SunCalc.swift`. Change the TypeScript first, run `pnpm fixtures`, and
    make the Swift pass against `fixtures/sky.json`.
  - `SavedPlace.swift` keeps the last place in the App Group's defaults
    (`group.com.ordinaryshapes.horizoncalendar`), where the app and the
    widget both read it.
  - `SpokenTime.swift` reads a Horizon Time as it's said to Siri, "tomorrow
    at 1 till set", and places it. It's the app's own, not a port. Speech
    comes back as ordinary words, so each label is read by sound and by
    meaning, and a word it doesn't understand makes it nothing, so that Siri
    asks again: never make it guess. A count past the middle of the day or
    night is kept (`HorizonMoment.countedInstant`), not clamped as the event
    sheet's wheels are, since six hours before sunset is a time however it
    reads.
- `HorizonCalendar/` — the app: `CalendarStore` (EventKit, reading and
  creating events), `LocationModel` (CoreLocation, reduced accuracy), and the
  views. Pressing and holding on a day or week timeline places a 1-hour
  draft block on a quarter hour of Horizon Time (`SunSnap`,
  `EventCreation.swift`) that the finger holds by its middle, so the time
  pill above the block stays clear of it, and that can be dragged
  into position before releasing to open `NewEventSheet`.
- `NewEventSheet.swift` is the app's own, not `EKEventEditViewController`,
  which only reads the clock. Each end is a date and a Horizon Time reading
  on that date's page (`HorizonMoment` in the kit), with the clock beneath;
  changing the date keeps the reading. Where the sun doesn't cross the
  horizon the clock is entered. It makes timed events only, since the
  timelines show no others. It edits existing events too, from their
  details (`EventDetailsSheet.swift`), which are the app's own as well, not
  `EKEventViewController`: that shows only the clock and fills itself in a
  moment after it appears. They show the times as the sheet does
  (`HorizonReadingLabel`), what the event is tied to, and the rest, read up
  front into `EventDetails` so the sheet opens filled in, and read again
  when the store's `revision` changes. Edit opens the sheet over them,
  filled in from the `EKEvent` and its tether; both have Delete Event
  (`DeleteEventButton`). A repeat or alerts the sheet has no choice for
  read as Custom and are saved as they were; only what was changed is
  written. An occurrence of a repeat asks whether a change is for it alone
  or from it on, the way Calendar does, and a change to the repeat,
  calendar or what it's tied to is only from it on. Every later occurrence
  of a tethered repeat is detached and holds no rule, so the series is
  found through its external identifier (`CalendarStore.series(of:)`).
- `SiriEvents.swift` — adding events by Siri, Spotlight and Shortcuts, with
  App Intents. An App Shortcut's phrase can only hold a value from a list
  given ahead, so there are two: `AddEventAtListedTime` takes the times most
  often said (`SpokenTime.choices`) in one breath, and `AddEvent` asks for
  any other, as text that `SpokenTime` reads. An app is allowed 1,000
  phrases, each listed time in each phrase being one. They save through the
  app's own `CalendarStore`, registered in `HorizonCalendarApp.init`, never
  one of their own, whose sun tethers would overwrite the app's. The event
  is tied to its reading, as that's what was asked for. Don't adopt Apple's
  calendar schema (`.calendar.createEvent`) for this: it hands the app a
  clock time Siri has already worked out, and Siri doesn't know what a
  tilset is. Names for the app in phrases, beside its own, are in
  Info.plist's `INAlternativeAppNames`.
- Sun tethers. Calendars hold only clock times, so an event kept to the sun
  has a `TetheredEvent` in `sun-tethers.json` (Application Support), chosen in
  the event sheet's "Tied to" (named for what's held, `SunAnchor.tie`; the clock only for an event already on it), and `SunTetherKeeper.swift` writes the clock times:
  each occurrence of a repeat a year ahead, saved on its own, and a one-time
  event again when its date changes. A detached occurrence is never moved
  again by `sync`, so one the person moved stays. Saving an edit sets a new
  anchor at the time chosen. A change from an occurrence on splits the
  series there (EventKit gives the rest new identifiers) and tethers the new
  part, leaving the earlier part's tether as it was; where it changes the
  time or what it's tied to, every occurrence from there on is moved to
  match, detached ones included (`realign`), as Calendar's own "future
  events" overrides single moves. Deleting ends a tether once nothing of
  the event is left. The arithmetic is the kit's
  (`SunTether.swift`, `TetheredEvent.swift`), and `SunTether.swift` ports
  `packages/horizon-time/src/sun-tether.ts`, which is its specification:
  change the TypeScript first, run `pnpm fixtures`, and make the Swift pass
  against `fixtures/sun-tether.json` (`SunTetherFixtureTests`). An anchor's
  JSON is the same on both sides, so the Chrome extension's tethers, which
  it keeps on the events themselves, read as the app's would. Known limits: nothing moves
  while the app is closed; changing "this and future events" of a series in
  another app can start a new series the app doesn't know; and the tethers
  stay on the one device.
- `HorizonCalendar/WatchFaces.swift` — the Apple Watch faces the app
  offers under Settings, where `WCSession` says a watch is paired (as Apple
  asks): Apple's own faces set up with the watch app's complications, added
  with ClockKit's `CLKWatchFaceLibrary`, each shown with its preview and
  Apple's badge (the asset catalog's `AddAppleWatchFace`). They're the
  site's, from the site's files (`apps/web/src/assets/watch-faces`, and the
  faces in `public/watch-faces`), which `project.yml` copies in; the watch
  app's README says how to add one.
- `HorizonCalendar/LockScreenWallpaper.swift` — a Lock Screen wallpaper
  that the clock disappears into, offered under Settings. iOS has no setting
  that hides the clock, and Depth Effect keeps it readable on purpose, so
  the wallpaper is one flat colour and the person sets the clock to the same
  colour, in its Solid style. The colours are black and the site's sky at
  its keyframes (`Sky.color(atElevation:)`), or the person's own. The image
  is the screen's `nativeBounds` in pixels (on iPad, a square as wide as the
  screen is long), written byte for byte in sRGB and saved to Photos as a
  PNG with add-only access, so its colour is exactly the hex the page gives.
- `HorizonTimeWidget/` — the widget extension: Horizon Time over the site's
  sky on the Home Screen, and in the system's tint on the Lock Screen.
  StandBy removes the sky, as it does every widget's background, and draws
  the rest straight onto black, so wherever `showsWidgetContainerBackground`
  is false the text takes the system's colours rather than the sky's, and
  the small family puts the label beside the digits at half their size,
  since StandBy scales the tile up but lays it out at the family's own
  width. The Lock Screen's rectangular family, about as wide, does the
  same. Each widget shows the reading with its flipside beneath in smaller
  type, where a line fits beneath. Its timeline has an entry at each change
  of either
  reading, since the flipside's minutes tick from the other crossing. It
  takes its own location fix where the person allows widgets their location
  (`NSWidgetWantsLocation`), and otherwise the app's saved place; the app
  reloads it when the place moves. The sky's images are the site's, copied
  in from `apps/web/src/assets/sky` by `project.yml`.
  - `SkyBackground.swift` draws the sky, and is compiled into the watch
    app's targets too, so it may use only what watchOS also has: SwiftUI,
    `UIImage` and ImageIO, no other UIKit. Build the watch app (the `iOS`
    workflow's `watch-macos` job) after changing it.
  - `HorizonWaveWidget.swift` is a second widget, for StandBy and, in the
    rectangular family, the Lock Screen: the sun's cycle as one cycle of a
    sine, on black in StandBy, with a mark on the horizon at the
    crossing the reading names, always in the middle, and a dot for now.
    Each half of the cycle takes half the width whatever its length, so the
    crests are where the reading switches crossings, and the wave turns over
    there to centre the next one.
- `scripts/run-simulator.sh` (`pnpm ios`) — regenerates the project, builds
  it with `xcodebuild` and replaces the app on a simulator with the new build,
  so what runs is always this checkout, whole.
- `scripts/run-device.sh` (`pnpm ios-perso-device`) — the same for a personal
  device, by cable or over the network: builds signed with the team in
  `project.yml`, then installs over the copy on the connected iPhone (or the
  device named in `DEVICE`) and launches it.
- `scripts/build-ipa.sh` — archives with the team in `project.yml` and, with
  `UPLOAD=1` (`pnpm ios-upload`), uploads to App Store Connect. `Info.plist` declares no
  non-exempt encryption; revisit that if the app adds networking or crypto.
- App icons are PNG, which the repository's webp check exempts for asset
  catalogs only. The app's, and the watch app's, are drawn from
  `AppIcon.svg`, the site's favicon mark on a background, by
  `scripts/render-app-icon.mjs`: edit the SVG, run the script, and commit
  them all, keeping the mark in step with `apps/web/public/favicon.svg`.
