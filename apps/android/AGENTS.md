# AGENTS.md — the Android apps

Two apps in one Gradle build, installed and released apart:

- Horizon Time & Calendar (`app/`): the iOS app (`apps/ios`) ported to
  Kotlin and Jetpack Compose, with its Home Screen widget in plain
  `RemoteViews`.
  Package and application ID `com.ordinaryshapes.horizoncalendar`, the iOS
  bundle ID.
- Horizon Clock (`clock/`): Horizon Time full screen for a tablet left on in
  a room, with no iOS counterpart. Application ID
  `com.ordinaryshapes.horizonclock`.

Both take compileSdk and targetSdk 37, the newest platform, and minSdk 29
(Android 10), which the README's Which devices explains. They share
`horizontimekit/` and the bundled font (`assets/`), and nothing else: neither
app's code reaches into the other's. Paths below are relative to
`apps/android/`.

The calendar follows the iOS app screen for screen and rule for rule, so
read `apps/ios/AGENTS.md` for the why of each behaviour; this file says where
Android differs and why.

- Gradle, Kotlin DSL, versions in `gradle/libs.versions.toml`. AGP 9 builds
  Kotlin into Android modules, so `org.jetbrains.kotlin.android` is never
  applied; the Compose compiler plugin's version sets Kotlin's. There's no
  `gradlew` committed yet: generate it once with `gradle wrapper` (it reads
  `gradle/wrapper/gradle-wrapper.properties`) and commit what it writes.
- `horizontimekit/` — Horizon Time in Kotlin, a plain JVM library with
  nothing beyond the JDK, so `gradle :horizontimekit:test` runs anywhere with
  a JDK. It ports the iOS app's `HorizonTimeKit` file for file, and through
  it the TypeScript specification:
  - `SunCalc.kt` and `HorizonTime.kt` port
    `packages/horizon-time/src/horizon-time.ts`. Change the TypeScript
    first, run `pnpm fixtures`, then make the Kotlin follow until its tests
    pass against `fixtures/horizon-time.json`. Keep the arithmetic in whole
    Unix milliseconds as `Double`s and the operation order as the JavaScript
    writes it; `Instant`s appear only at the API's edges (`Instants.kt`).
  - `Sky.kt` ports `apps/web/src/lib/sky.ts`, checked against
    `fixtures/sky.json`, as the iOS port is.
  - `Day.kt`, `Daylight.kt`, `SunPhase.kt`, `TimelineLayout.kt`, `Week.kt`
    and `HiddenCalendars.kt` port their Swift namesakes. `HorizonWave.kt`
    is the iOS wave widget's private `Wave`, made public here so Horizon
    Clock can draw it and the JVM can test it against the reading
    (`HorizonWaveTests`). `Week.kt` numbers
    weekdays as `java.time.DayOfWeek` does (Monday 1), where the Swift
    numbers them as Foundation does (Sunday 1). Where the kit takes a
    `Calendar` on iOS it takes a `ZoneId` here.
  - Its tests port the Swift tests one for one. It compiles against Java
    17's API (`-Xjdk-release=17`), so nothing newer reaches Android 10.
- `app/` — the app:
  - `CalendarStore` reads the calendar provider (`CalendarContract`),
    read-only: calendars that sync events, and occurrences from `Instances`,
    all-day and cancelled ones left out, each in the colour its colour key
    names in the `Colors` table where it has one: AOSP's provider updates
    `DISPLAY_COLOR` for a key only when an event is inserted, so an event
    recoloured since would show its calendar's colour. It watches the provider and bumps
    `revision` after a burst of changes settles. `LocationModel` asks the
    platform's `LocationManager` for an approximate fix (no Play services).
    `PlaceStore` keeps the last place; the widgets run in the app's
    process, so they read the same preferences. `Permissions` gives
    Android's granted-or-not the iOS app's three states by remembering what
    it has asked for.
  - `TimelineModel` is `DayTimeline.Model`: everything a day's timeline
    shows short of an hour's height, with every instant held as hours from
    the top of the frame. `TimelineModels` builds them off the main thread
    and caches them by everything they depend on. A page keeps showing its
    model while a new one for the same day builds, and the pager composes the
    pages either side, so a swipe finds them drawn.
  - `ui/TimelineDrawing.kt` draws a timeline into a canvas: one per day's
    page, one for a week's seven columns and gutter. The pages read the
    scroll offset only while drawing, so scrolling redraws and lays nothing
    out, and a pinch, which changes the hour height each frame, measures only
    the events' text (cached). Nothing on either path runs solar maths,
    formats a date, or reads the provider: keep it that way.
  - `ui/TimelinePages.kt` is `TimelinePages`, `PagerPosition` and
    `DateSpan`: a `HorizontalPager` over one vertical scroll that every page
    reads. The scroll is a single offset (`TimelineScroll`) rather than a
    scroll view's state, so a pinch sets the hour height and the offset in
    one change, clamped to bounds worked out from the hour height rather
    than read back from a layout a frame behind. The pinch is seen in the
    initial pointer pass, before the pager and the scroll, so two fingers
    neither page nor scroll. Today slides a single page through a stand-in,
    as on iOS.
  - `ui/DayPager.kt` and `ui/WeekPager.kt` are the two spans, each under the
    `CalendarBar` (`ui/CalendarBar.kt`), drawn by the screen as on iOS. The
    week begins on the locale's first day (`WeekFields`).
  - Tapping an event opens it in the person's calendar app (`openEvent`), as
    iOS shows Calendar's event view; a sheet of the app's own stands in only
    where no calendar app answers.
- `app/.../widget/` — the Home Screen widget, in plain `RemoteViews`:
  - The launcher keeps the widget's time, never the app. Android can hold back
    any alarm, job or process, so nothing the app has to wake for may be what
    makes the time right. Each count is a `Chronometer`, which the launcher
    ticks; the kit's `LiveReading` says what to hand it and when it next needs
    setting, and its tests run a year of it with every redraw as late as it's
    allowed to be. It isn't Glance, which has no `Chronometer` and draws
    through WorkManager, one more thing Android can hold back.
  - A `Chronometer` always writes seconds. Its format goes through
    `java.util.Formatter`, whose precision cuts them off (`%.4s` of
    `4:30:12`), but only where the hours can't change in number before the
    next redraw; elsewhere, and under an hour, the seconds show.
  - `HorizonTimeWidget.kt` is the iOS Home Screen widget: the reading and its
    flipside over the site's sky, sized to the widget (`Family`), its text
    measured to fit since a widget's can't shrink. Widgets on people's Home
    Screens are bound to `HorizonTimeWidgetReceiver` by name: never rename it.
    `SkyPainter` paints the sky into a bitmap with Android's canvas, as
    `SkyBackground.swift` draws it, from the site's own images: the build
    adds `apps/web/src/assets/sky` as the app's assets, so renaming one
    there breaks this build.
  - It reads the app's saved place: Android gives a widget no fresh fix
    without background location, which a calendar doesn't need.
  - `WidgetTicks` sets the alarm that redraws it, every ten minutes for the
    sky and at `LiveReading.changesAt`. Non-waking, so one that falls due with
    the screen off goes off as it comes on, and set before drawing, so a
    failed drawing can't end the chain. Exact where the person allows exact
    alarms (Settings links to the system page); otherwise it's set early, by
    as much as Android may be late. The widget's half-hourly periodic update
    restarts it if it's ever cleared.
- `assets/` — what both apps bundle, added to each one's assets by its
  `build.gradle.kts`: Nunito (OFL), the rounded face the calendar's cover
  screen and the clock draw their digits in, since AOSP has none.
- `clock/` — Horizon Clock, its own app: Horizon Time full screen, to leave
  on in a room, made first for the Daylight DC-1, whose 10.5" reflective LCD
  is monochrome and lit by the room by day and an amber backlight at night.
  It's apart from the calendar so a tablet that's only ever a clock never
  asks for calendars, exact alarms or the overlay permission.
  - `ClockView` draws it with Android's canvas: the reading, its flipside,
    and the iOS wave widget's wave across the whole width with the night's
    lobe shaded. Opaque greys only, never the sky: a monochrome panel shows
    colour as its brightness, where the sky's hues collapse into one another.
    The Paper face is black on white, the panel's widest contrast in room
    light; Night is nothing brighter than mid-grey on black, so dark pixels
    hold back the backlight; Automatic turns between them where the site's
    sky does (`Sky.scheme`). It redraws at each change of either reading
    (each one's `changesAt`), at most a minute apart, and drifts a few
    pixels a minute, which an LCD doesn't need but an OLED phone left on a
    charger does.
  - `ClockDreamService` is it as Android's screen saver, which runs while
    the device is idle on its charger or dock: the way to keep it on in a
    room without holding the tablet awake off the charger.
    `ClockActivity` is it full screen with `keepScreenOn`, for devices whose
    screen saver can't be chosen; the launcher shortcut
    (`res/xml/shortcuts.xml`) opens it.
  - `SettingsActivity` is what the launcher opens, and what the system's
    screen saver page opens for the dream's settings
    (`res/xml/clock_dream.xml`): it opens either, chooses the face
    (`ClockPreferences`), and sets the place. In Compose and Material 3,
    in black and white rather than Material's tinted surfaces.
  - `Place.kt` is the clock's own place, not the calendar's: `Locator`
    takes one fix from `LocationManager` as the calendar's `LocationModel`
    does, each time the settings, the clock or the screen saver open, and
    `PlaceStore` keeps it. A tablet with no GPS and no Google services may
    never find itself, so the place can be typed in instead, and a typed
    place stays until the person asks for the device's again. A screen
    saver may be refused a fix as a background app; the saved place stands
    then.
  - Its launcher icon is the calendar's mark on black, a copy of the
    calendar's foreground; keep the two in step.
- Icons are vectors: the launcher icon redraws `apps/ios/AppIcon.svg`'s mark
  as an adaptive icon (`res/drawable/ic_launcher_foreground.xml`). Keep the
  two in step.
- `.github/workflows/android.yml` runs the kit's tests and builds both apps
  on Linux for changes to them or the fixtures.
