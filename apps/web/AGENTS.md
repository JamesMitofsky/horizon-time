# AGENTS.md — the site

Astro site with Svelte 5 islands, deployed to Vercel. Paths below are relative
to `apps/web/`; the repository's layout and checks are in the root `AGENTS.md`.

The site is Horizon Time in three pages: now (`/`) and the planner (`/plan`),
both static, plus an on-demand page for one shared moment (`/shared`) with its
preview image and calendar file (`/shared.png`, `/shared.ics`). Every other
page previews as Horizon Time now where the fetcher is, an image rendered on
demand (`/now.png`). Route paths live in `src/lib/routes.ts`.

- `src/components/` — `SitePage.astro` is the shell every page renders
  through; `islands/` holds the now view, the converter and the pieces they
  share (place line), plus the converter's share button and the page's sky
  (`PageSky.svelte`).
- Navigation is client-side (Astro's `ClientRouter`, in `Base.astro`), so the
  sky stays up across pages. Each page names its sky to `SitePage` (`sky`): a
  moment known on the server, or `"live"`, where its island hands the moment
  over with `drawLiveSky` (`src/lib/page-sky.svelte.ts`). The swap that keeps
  the sky in place is `src/lib/page-swap.ts`.
- `src/lib/` — shareable moments (`horizon-moment.ts`), their preview image and the current reading's
  (`horizon-moment-image.ts`) and calendar event
  (`horizon-moment-calendar.ts`), and the viewer's location
  (`viewer-location.svelte.ts`; on the server, `request-location.ts`).
- Horizon Time itself is `@horizon-time/core` (`packages/horizon-time`).
- `src/dev/` — pages injected only under `astro dev`
  (`src/integrations/dev-tools.mjs`).
- `src/lib/sky.ts` is also the specification for the iOS widget's sky:
  `scripts/sky-fixtures.ts` writes `fixtures/sky.json` from it
  (`pnpm fixtures`), and `pnpm check` fails when that's out of date. The
  widget draws the images in `src/assets/sky` too, so renaming one breaks
  its build.
- Raster images must be `.webp`; the root `scripts/check-webp-images.mjs`
  gates it.
