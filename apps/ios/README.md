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
