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

Choose your team under Signing & Capabilities, then run. Run `xcodegen` again
after adding or removing files.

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
