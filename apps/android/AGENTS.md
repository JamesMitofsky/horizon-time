# AGENTS.md — the Android app

Horizon Time & Calendar for Android: the iOS app (`apps/ios`) ported to
Kotlin and Jetpack Compose, with its Home Screen widget in plain `RemoteViews`. Package
and application ID `com.ordinaryshapes.horizoncalendar`, the iOS bundle ID.
compileSdk and targetSdk 37, the newest platform; minSdk 29 (Android 10),
which the README's Which devices explains. Paths below are relative to
`apps/android/`.

It follows the iOS app screen for screen and rule for rule, so read
`apps/ios/AGENTS.md` for the why of each behaviour; this file says where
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
    and `HiddenCalendars.kt` port their Swift namesakes. `Week.kt` numbers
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
- Icons are vectors: the launcher icon redraws `apps/ios/AppIcon.svg`'s mark
  as an adaptive icon (`res/drawable/ic_launcher_foreground.xml`). Keep the
  two in step.
- `.github/workflows/android.yml` runs the kit's tests and builds the app on
  Linux for changes to it or the fixtures.
