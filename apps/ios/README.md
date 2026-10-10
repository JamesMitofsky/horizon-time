# Horizon Time & Calendar

Your Apple Calendar, one day at a time, where a day runs from one sunrise to
the next instead of midnight to midnight. The gutter reads Horizon Time
(`3:00 pastrise`, `1:00 tilset`, …) with the clock time beneath, and each
event shows its start both ways. A calendar picker chooses which calendars
appear, and remembers.

It only reads your calendars, and only uses your approximate location, to
know where the sun rises. It runs on iPhone, iPad and Mac, where ⌘T, ⌘← and
⌘→ go to today and the days either side (on the Mac, from the Go menu too).

Its widget shows Horizon Time now. On the Home Screen, in StandBy and on the
Mac's desktop it sits over the site's sky as it stands where you are: a glow
round the sun's place, rising out of the bottom-right corner and setting into
the bottom-left, with stars by night and clouds that fade into it. On the
Lock Screen, where the system tints every widget, it's the reading inline, in
a ring that fills through the day or night, or with the crossing ahead.

The Mac app is native SwiftUI rather than Mac Catalyst, so it has the Mac's
own toolbar, menus and windows. EventKitUI, whose event view iPhone and iPad
show, isn't on the Mac, so the Mac shows an event's details in a view of its
own.

## Building

Needs Xcode 16 or later and [XcodeGen](https://github.com/yonaskolb/XcodeGen)
2.38 or later, the first to build one target for several platforms.

```bash
brew install xcodegen
cd apps/ios
xcodegen            # writes HorizonCalendar.xcodeproj (not committed)
open HorizonCalendar.xcodeproj
```

Or build and run this checkout's app on a simulator in one step, from the
repository root:

```bash
pnpm ios            # regenerate, build, quit the old copy, install, launch
pnpm ios --clean    # the same, building from nothing
pnpm ios --reset    # the same, uninstalling first: fresh data and prompts
```

It goes through `xcodebuild` and `simctl` rather than Xcode's window, so it's
always this checkout that runs, whatever Xcode has open, and always the whole
app: every run replaces the copy on the simulator, and it says which branch
and commit it's running. It uses the simulator named in `SIMULATOR`, or else a
booted iPhone, or else the first iPhone on the newest iOS, and opens Device Hub
(Simulator before Xcode 27) to show it. For an iPad, name one, e.g.
`SIMULATOR="iPad Pro 13-inch (M4)" pnpm ios`; `xcrun simctl list devices`
lists them.

The Mac app runs the same way, on this Mac:

```bash
pnpm mac            # regenerate, build, quit the old copy, open the new one
pnpm mac --clean    # the same, building from nothing
```

A Mac build has to be signed to run, since the sandbox and the App Group
need a provisioning profile, so it signs for development with the team in
`project.yml`, registering the Mac with the account in Xcode → Settings →
Accounts the first time.

The team in `project.yml` signs the app. To run on a device under another team,
choose it under Signing & Capabilities. Run `xcodegen` again after adding or
removing files.

## Releasing

```bash
UPLOAD=1 apps/ios/scripts/build-ipa.sh                  # iPhone and iPad
PLATFORM=macOS UPLOAD=1 apps/ios/scripts/build-ipa.sh   # Mac
```

Archives the app and uploads it to App Store Connect for TestFlight, signed with
the Apple account in Xcode → Settings → Accounts. Without `UPLOAD=1` it only
writes an `.ipa`, or for the Mac a `.pkg`, to `apps/ios/build/`. Each run takes
a new build number from the date and time; the version is `MARKETING_VERSION`
in `project.yml`.

Every platform shares one bundle ID, so the Mac app is a second platform of
the same App Store Connect app, bought once with the iPhone and iPad app. Add
macOS to that app in App Store Connect before the first Mac upload.

## Testing

```bash
cd apps/ios/HorizonTimeKit
swift test
```

`HorizonTimeKit` is Horizon Time in Swift, ported from
`packages/horizon-time`, and its tests check it against
`fixtures/horizon-time.json`, which that package generates. The widget's sky
is ported from the site's (`apps/web/src/lib/sky.ts`) and checked against
`fixtures/sky.json`, which the site generates. CI runs them on
Linux for every pull request that touches the app or the fixtures. The macOS
job, which builds the app for iPhone and iPad and for the Mac too, runs only
when started by hand from the Actions tab.
