# Horizon Time

[Horizon Time](https://paragonday.systems/) — how long since or until the sun
crosses the horizon where you are — right now, and a converter for planning a
moment in it. A planned moment can be shared as a link, which previews as that
moment's reading and adds to a calendar. Each reading comes with its flipside,
the same moment counted from the other crossing, smaller: `3:48 tilset` with
`6:57 pastrise`.

## Development

From the repository root:

```bash
pnpm install
pnpm dev
```

`/dev/og-preview` (dev server only) shows how a shared moment's link renders in
chat apps.

## Routes

| Route                       | What it is                                                             |
| --------------------------- | ---------------------------------------------------------------------- |
| `/`                         | Horizon Time now, where you are. Static.                               |
| `/now.png`                  | Every other page's link-preview image: Horizon Time now, by IP.        |
| `/plan`                     | The converter, for planning a moment to share. Static.                 |
| `/shared?at=&lat=&lon=&tz=` | One shared moment. Rendered on demand.                                 |
| `/shared.png?…`             | That moment's link-preview image. Rendered on demand.                  |
| `/shared.ics?…`             | That moment as a calendar file. Rendered on demand.                    |
| `/moment`, `/moment.png`    | Old addresses of the two above, redirected so sent links keep working. |
| `/api/approximate-location` | The visitor's rough location from Vercel's IP geolocation.             |
| `/privacy-policy`           | The privacy policy for the site and the apps. Static, noindex.         |
| `/terms-of-service`         | The terms of service for the site and the apps. Static, noindex.       |
| `/help`                     | Support: how to reach me, and common questions. Static.                |

## Domain

The site's origin comes from Vercel's `VERCEL_PROJECT_PRODUCTION_URL` at build
time (see `astro.config.mjs`), so attaching a domain in the Vercel project is
the only step needed — nothing in the code names it.

## Deployment

The Vercel project's Root Directory is `apps/web`. Vercel finds the pnpm
workspace above it and installs from the repository root. Commits that only
touch projects the site doesn't build from skip the deployment
(`scripts/vercel-ignore-build.sh`).
