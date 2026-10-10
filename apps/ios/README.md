# Horizon Time & Calendar

Your Apple Calendar, one day at a time, where a day runs from one sunrise to
the next instead of midnight to midnight. The gutter reads Horizon Time
(`3:00 pastrise`, `1:00 tilset`, …) with the clock time beneath, and each
event shows its start both ways. A calendar picker chooses which calendars
appear, and remembers.

It only reads your calendars, and only uses your approximate location, to
know where the sun rises.

## Building

Needs Xcode 16 or later and [XcodeGen](https://github.com/yonaskolb/XcodeGen).

```bash
brew install xcodegen
cd apps/ios
xcodegen            # writes HorizonCalendar.xcodeproj (not committed)
open HorizonCalendar.xcodeproj
```

The team in `project.yml` signs the app. To run on a device under another team,
choose it under Signing & Capabilities. Run `xcodegen` again after adding or
removing files.

Or do all of that and run the app on a simulator in one step:

```bash
apps/ios/scripts/open-in-xcode.sh            # regenerate, open, run
apps/ios/scripts/open-in-xcode.sh --no-run   # regenerate and open only
```

It uses a simulator that's already booted, or else the first iPhone one, or
the one named in `SIMULATOR`. The first time, macOS asks to let your terminal
control Xcode.

## Previews

`RootView.swift` previews the whole app, and `DayTimeline.swift` a single
day's timeline at dawn and at dusk. Open either and show the canvas with ⌥⌘↩:
it redraws a moment after each change. They run on a sample week in Lyon
(`SampleData.swift`), so they need no calendar or location access. The app
preview is live, so you can page between days, open the calendar picker and
tap events.

## Releasing

```bash
UPLOAD=1 apps/ios/scripts/build-ipa.sh
```

Archives the app and uploads it to App Store Connect for TestFlight, signed with
the Apple account in Xcode → Settings → Accounts. Without `UPLOAD=1` it only
writes an `.ipa` to `apps/ios/build/`. Each run takes a new build number from
the date and time; the version is `MARKETING_VERSION` in `project.yml`.

## Testing

```bash
cd apps/ios/HorizonTimeKit
swift test
```

`HorizonTimeKit` is Horizon Time in Swift, ported from
`packages/horizon-time`, and its tests check it against
`fixtures/horizon-time.json`, which that package generates. CI runs them on
Linux for every pull request that touches the app or the fixtures. The macOS
job, which builds the app too, runs only when started by hand from the Actions
tab.
