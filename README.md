# Horizon Time

[Horizon Time](https://paragonday.systems/) — how long since or until the sun
crosses the horizon where you are.

| Project                                          | What it is                                                                                   |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| [`apps/web`](apps/web)                           | The site: Horizon Time now, and a planner for sharing a moment in it.                        |
| [`apps/ios`](apps/ios)                           | Horizon Time & Calendar, an iOS app: your Apple Calendar with each day sunrise to sunrise.   |
| [`apps/watch`](apps/watch)                       | Horizon Time for Apple Watch: the reading over the sky, and complications for any face.      |
| [`apps/android`](apps/android)                   | Horizon Time & Calendar for Android: the iOS app's calendar and widgets, in Kotlin.          |
| [`apps/watchy`](apps/watchy)                     | Horizon Time for Watchy, an e-paper watch: a watch face, as ESP32 firmware.                  |
| [`apps/chrome`](apps/chrome)                     | Horizon Time for Google Calendar: a Chrome extension reading Calendar's hours in it.         |
| [`apps/call`](apps/call)                         | Browser video calls for up to 12 people, on Cloudflare's free tiers.                         |
| [`apps/app-store`](apps/app-store)               | The App Store artwork: screenshots, the App Preview and the store copy, drawn from the spec. |
| [`packages/horizon-time`](packages/horizon-time) | Horizon Time itself, and the golden fixtures other implementations test against.             |

## Development

A pnpm workspace. From the repository root:

```bash
pnpm install
pnpm dev      # the site
pnpm build    # the site, after the repository's checks
pnpm fixtures # regenerate fixtures/horizon-time.json after changing the spec
```

The iOS app builds with Xcode; see [`apps/ios`](apps/ios). The Android app
builds with Gradle or Android Studio; see [`apps/android`](apps/android). The
Chrome extension builds with `pnpm --filter @horizon-time/chrome build`; see
[`apps/chrome`](apps/chrome). The call service runs locally with
`pnpm --filter @horizon-time/call dev`; see [`apps/call`](apps/call).

# License

MIT
