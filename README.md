# Horizon Time

A one-page converter between clock time and
[Horizon Time](https://paragonday.systems/) — how long since or until the sun
crosses the horizon where you are. Any moment can be shared as a link, and the
link previews as that moment's reading.

## Development

```bash
pnpm install
pnpm dev
```

`/dev/og-preview` (dev server only) shows how a shared moment's link renders in
chat apps.

## Routes

| Route                       | What it is                                                   |
| --------------------------- | ------------------------------------------------------------ |
| `/`                         | The converter. Static.                                       |
| `/moment?at=&lat=&lon=&tz=` | The converter opened on a shared moment. Rendered on demand. |
| `/moment.png?…`             | That moment's link-preview image. Rendered on demand.        |
| `/api/approximate-location` | The visitor's rough location from Vercel's IP geolocation.   |

## Domain

The site's origin comes from Vercel's `VERCEL_PROJECT_PRODUCTION_URL` at build
time (see `astro.config.mjs`), so attaching a domain in the Vercel project is
the only step needed — nothing in the code names it.

# License

MIT
