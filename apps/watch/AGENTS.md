# AGENTS.md — the Apple Watch app

Sunful Timekeeping for Apple Watch: a watch-only SwiftUI app, watchOS 10+, built
from an XcodeGen spec, with WidgetKit complications. Paths below are relative
to `apps/watch/`; the repository's layout and checks are in the root
`AGENTS.md`.

Apple doesn't let anyone else make a watch face, and still didn't in watchOS
27, so the face is made from the two things it does allow: the app, which
is the face full-screen while it's open, and complications, which put the
reading on the system's own faces. Nothing here should pretend otherwise,
e.g. by calling the app a face in its strings. What Apple does let anyone
share is one of its own faces set up with these complications: the iOS app
and the site offer some, and the README's Sharing faces says how to add
one.

- `project.yml` — the XcodeGen spec. The `.xcodeproj` is generated and
  ignored, so add files on disk and never edit a project file. Three
  targets, as Xcode's Watch App template has them: `HorizonTime`, an iOS
  stub with no code that carries the root bundle ID and packages the watch
  app for the App Store (nothing installs on the iPhone); `HorizonTimeWatch`,
  the app, one watchOS target with no WatchKit extension; and
  `HorizonTimeComplications`, the widget extension. Their bundle IDs nest
  (`com.ordinaryshapes.horizontime`, `.watchkitapp`, `.complications`) and
  never change. The deployment target is watchOS 10; the README says why,
  and what raising it costs.
- HorizonTimeKit (`../ios/HorizonTimeKit`) is the Horizon Time this app
  reads, the iOS app's own, tested on Linux against the fixtures. Anything
  Foundation-only that both apps need belongs there, with a test, as
  `SunPhase` does. The app and its complications share the iOS app's App
  Group, which the kit names: a group belongs to the team, and the watch
  keeps its own container of it.
- `../ios/HorizonTimeWidget/SkyBackground.swift` is compiled into both watch
  targets, so the watch's sky is the iOS widget's and the site's. It may
  use only what watchOS has too: SwiftUI, `UIImage` and ImageIO, no other
  UIKit. watchOS's ImageIO can't decode WebP, so a build phase of both
  targets, `scripts/sky-images.sh`, converts the site's images to PNG into
  each bundle: the site's files stay the only copy.
- `Shared/` is compiled into both watch targets: `Moment`, the reading, its
  flipside and the phase at one instant, and the type and colours.
- `HorizonTimeWatch/` — the app.
  - `FaceView.swift` is the face: the reading large, its label beneath and
    its flipside beneath that, over the site's sky, with a ring round the
    screen's edge filling clockwise from six through the phase under way,
    black by day and white by night, as the Garmin face's ring does. It's a
    `ConcentricRectangle`, the only thing that knows the display's corners,
    so there's no ring before watchOS 26: a guessed radius leaves the gap
    uneven where it turns. The
    system draws the clock's time over every app, so the face doesn't. It
    redraws at each instant either reading changes (`FaceSchedule`), not
    every second: nothing on it moves faster than a minute. In Always On
    (`isLuminanceReduced`) the sky goes and the rest is grey on black, and
    the system redraws at most once a minute, so a reading there can be up
    to a minute late.
  - `LocationModel.swift` is the iOS app's, less its migration: a
    reduced-accuracy fix whenever the app comes to the front, saved to the
    App Group's defaults, reloading the complications when it moves. A
    watchOS widget can't take a fix of its own (Apple offers
    `NSWidgetWantsLocation` and `isAuthorizedForWidgetUpdates` on iOS and
    macOS only), so the complications read the place the app last saved.
- `HorizonTimeComplications/` — the complications, in the four families
  watchOS offers: inline, circular (the reading in a ring through the
  phase, its flipside along Infograph's bezel), corner (the digits, with
  the label along the bezel), and rectangular (the reading with its label
  beside it and its flipside beneath). The rectangular family is also the
  app's card in the Smart Stack, where it shows its container background,
  the sky, and takes the sky's ink; on a face the system tints it. Each
  timeline has an entry at each change of either reading, as the iOS
  widget's does.
- The app icon is drawn from `../ios/AppIcon.svg` by
  `../ios/scripts/render-app-icon.mjs`, with the iOS app's: edit the SVG, run
  the script, and commit them all.

## Checking it

Nothing of the watch app runs on Linux, since all of it is SwiftUI and
WidgetKit; its Horizon Time is the kit's, which CI tests there. The `iOS`
workflow's `watch-macos` job, started by hand from the Actions tab like the
iOS app's macOS build, builds the watch app for the simulator and the App
Store package for devices. Run it after changing anything here, or
`SkyBackground.swift`.

## Running it

`pnpm watch` (`scripts/run-simulator.sh`) regenerates the project, builds
the app and replaces it on a watch simulator, as `pnpm ios` does for the
iPhone. A watch-only app installs on a watch simulator alone, with no iPhone
paired.
