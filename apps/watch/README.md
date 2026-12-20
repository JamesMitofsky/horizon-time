# Sunful Timekeeping for Apple Watch

Horizon Time on your wrist: how long since or until the sun crosses the
horizon where you are, `4:30 pastrise`, with its flipside beneath,
`7:11 tilset`.

Apple doesn't let other developers make watch faces, so this comes as two
parts:

- **The app** is the face, full-screen: the reading over the site's sky as
  it stands where you are, with a ring round the edge of the screen that
  fills through the day in black, then through the night in white (from
  watchOS 26, which lets the ring follow the screen's own corners). With
  your wrist down it dims to grey on black. To keep it up longer once you
  lower your wrist, set Settings → General → Return to Clock to a longer
  time.
- **Complications** put the reading on Apple's own faces: in a line of
  text, in a circle that fills through the day or night, in a corner, or
  as a rectangle with the flipside beneath, which is also the app's card
  in the Smart Stack, over the sky. They read the place the app last
  found, so open the app now and then when you travel.

It only uses your approximate location, to know where the sun rises, and
never sends it anywhere. It's a watch-only app: nothing installs on your
iPhone.

## Which watches

watchOS 10 or later, which is every Apple Watch from the Series 4 (2018) on:
every Series since, every SE and every Ultra.

That floor is set by Apple's tools rather than by anything the app needs.
From April 2027 the App Store takes only apps built with the watchOS 27 SDK,
so Xcode 27, and Xcode 27 can target watchOS 9 at the oldest and debug on
watchOS 10 at the oldest
([Xcode support](https://developer.apple.com/support/xcode/),
[upcoming requirements](https://developer.apple.com/news/?id=k1mtkt1k)).
watchOS 9 runs on no watch that watchOS 10 doesn't, so 10 costs no one, and
the Series 3, the last watch below the line, stopped at watchOS 8. Raising
the target drops watches: watchOS 11 drops the Series 4, 5 and first SE,
and watchOS 27 runs only on the Series 9 and later, the SE 3 and the
Ultra 2 and later.

## Building

Needs Xcode 27 or later and [XcodeGen](https://github.com/yonaskolb/XcodeGen).

```bash
brew install xcodegen
cd apps/watch
xcodegen            # writes HorizonTimeWatch.xcodeproj (not committed)
open HorizonTimeWatch.xcodeproj
```

Or build and run this checkout's app on a watch simulator in one step, from
the repository root:

```bash
pnpm watch          # regenerate, build, quit the old copy, install, launch
pnpm watch --clean  # the same, building from nothing
pnpm watch --reset  # the same, uninstalling first: fresh data and prompts
```

It uses the simulator named in `SIMULATOR`, or else a booted Apple Watch, or
else the first Apple Watch on the newest watchOS.

To release, `pnpm watch-upload` (`scripts/build-ipa.sh` with `UPLOAD=1`)
archives the `HorizonTime` scheme, the iOS stub that carries the watch app
to the App Store, for any iOS device, and uploads it to App Store Connect
with the account signed in to Xcode, as `pnpm ios-upload` does for the iPhone
app. Without `UPLOAD=1` it only writes the `.ipa` to `build/`. Each build
number is the date and time, so every upload is new; the version is
`MARKETING_VERSION` in `project.yml`. Its App Store record needs creating
first, for `com.ordinaryshapes.horizontime`.

## Sharing faces

Apple won't let us draw a face, but it does let us hand out one of its own,
set up with Horizon Time's complications, as a `.watchface` file
([Apple's guide](https://developer.apple.com/documentation/clockkit/sharing-an-apple-watch-face)).
The iOS app offers them under Settings → Apple Watch Faces, where an Apple
Watch is paired, and the site at `/apps`. Adding one offers to
install this app if it isn't there yet.

The complications on a shared face have to come from an App Store or
TestFlight build: a face exported with a build from Xcode won't add. So
first install the watch app from TestFlight, then for each face:

1. On the iPhone, in the Watch app (or in the watchOS simulator), set up the
   face with Horizon Time's complications, then share it by **email** to
   yourself. Email is the only way that sends Apple's preview with the face.
2. Save the attachment as `apps/web/public/watch-faces/<id>.watchface`,
   where `<id>` is the face's name in lowercase words joined by hyphens,
   e.g. `modular-ultra`.
3. Convert the preview to WebP, beside the list:
   `cwebp -lossless preview.png -o apps/web/src/assets/watch-faces/<id>.webp`.
4. Add it to `apps/web/src/assets/watch-faces/watch-faces.json`, in the
   order to show it:

   ```json
   {
     "id": "modular-ultra",
     "name": "Modular Ultra",
     "watches": "Apple Watch Ultra"
   }
   ```

Some faces are on only some watches, so offer at least one that every
watch has, such as Modular, beside any that aren't.

With the first face, add Apple's Add Apple Watch Face badge, which Apple
asks every face be offered with. It's in
[Apple's design resources](https://developer.apple.com/design/resources/)
(`Glyph-Add-Apple-Watch-Face.dmg`, which asks you to accept Apple's licence
before it opens). Its vector badge goes to
`apps/web/src/assets/add-apple-watch-face.svg`, and into the iOS app's
asset catalog as an image set named `AddAppleWatchFace`, with Preserve
Vector Data on.

`pnpm check` (`scripts/check-watch-faces.mjs`, run before every commit too)
fails until the list, the files and the badges agree.

## Testing

Its Horizon Time is HorizonTimeKit's, the iOS app's, whose tests check it
against the fixtures (see [`apps/ios`](../ios)). CI builds the watch app
itself in the `iOS` workflow's macOS job, started by hand from the Actions
tab.
