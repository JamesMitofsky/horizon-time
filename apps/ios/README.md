# Horizon Time & Calendar

Your Apple Calendar, one day or one week at a time, where a day runs from one
sunrise to the next instead of midnight to midnight. The gutter reads Horizon
Time (`3:00 pastrise`, `1:00 tilset`, …) with the clock time beneath, and each
event shows its start both ways, its Horizon reading with its flipside. A week lays its seven days side by side,
each shaded by its own daylight. A calendar picker, in Settings, chooses
which calendars appear, and remembers.

It accesses your calendars so you can view, add and edit events, and only uses
your approximate location, to know where the sun rises.

Press and hold the timeline to add an event, entering its times in Horizon
Time. It lands on a quarter hour of Horizon Time, and can be kept to the sun: as it repeats or moves to another
date it stays, say, at solar noon, whatever the clock says then. Open the app
now and then for an endless repeat, which it moves a year ahead at a time.

Siri adds events too, in Horizon Time. Say "Create an event tomorrow at 1 till
set in Horizon Time", and it asks what the event is called, adds it an hour
before tomorrow's sunset, and says the day and the clock time back. That works
for today, tomorrow or no day at all, at sunrise, sunset and the round counts
either side of them. For anything else say "Create an event in Horizon Time"
and give the time when it asks: "Friday at 2:20 past rise", or "January 5th at
half an hour before sunset for two hours". The same actions are in Shortcuts.
Open the app once first, to allow your calendar and your location.

Settings also makes a Lock Screen wallpaper that the clock disappears into:
one flat colour at your screen's exact size, black or one of the sky's, which
you match the clock to with the steps beside it. iOS has no setting that
hides the clock, so this is the nearest thing. Saving it asks only to add to
your photos, never to see them.

Its widget shows Horizon Time now, with its flipside beneath in smaller type:
the same moment counted the other way, `7:11 tilrise` under `5:18 pastset`.
On the Home Screen it sits over the site's sky as it stands where you are: a
glow round the sun's place, rising out of the bottom-left corner and setting
into the bottom-right, with stars by night and clouds that fade into it.
StandBy takes every widget's background away, so there it's the readings
alone, the label beside the digits. On the Lock Screen, where the system tints
every widget, it's the reading inline, in a ring that fills through the day or
night, or with its label beside the digits and its flipside beneath. No widget
shows a sunrise's or sunset's clock time: those are the app's.

A second widget, Horizon Wave, is made for StandBy and the Lock Screen, where
it's two blocks wide: it draws the day and night as a wave through the horizon,
with a mark where the sun crosses it and a dot for now.

## Which devices

iOS 18 or later, on iPhone and iPad, built with the newest SDK, iOS 27's from
Xcode 27. The two are separate settings. The SDK decides which APIs the app
can call and how the newest iOS treats it: an app built with an older SDK runs
on iOS 27 in compatibility with the iOS it was built for. The deployment
target (`deploymentTarget` in `project.yml`) decides the oldest iOS it
installs on, and Xcode 27 can ship to iOS 15 at the oldest and debug on iOS 17
at the oldest ([Xcode support](https://developer.apple.com/support/xcode/)),
so building with it costs no one. Anything newer than iOS 18 goes behind
`if #available`, as the bar's Liquid Glass does for iOS 26.

## Building

Needs Xcode 27 or later and [XcodeGen](https://github.com/yonaskolb/XcodeGen).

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
(Simulator before Xcode 27) to show it.

The team in `project.yml` signs the app. To run on a device under another team,
choose it under Signing & Capabilities. Run `xcodegen` again after adding or
removing files.

## Releasing

```bash
pnpm ios-upload    # UPLOAD=1 apps/ios/scripts/build-ipa.sh
```

Archives the app and uploads it to App Store Connect for TestFlight, signed with
the Apple account in Xcode → Settings → Accounts. It stops before archiving if
the selected Xcode's iOS SDK is older than iOS 27's, so nothing ships built for
an older iOS. Without `UPLOAD=1` it only
writes an `.ipa` to `apps/ios/build/`. Each run takes a new build number from
the date and time; the version is `MARKETING_VERSION` in `project.yml`.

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
job, which builds the app too, runs only when started by hand from the Actions
tab.
