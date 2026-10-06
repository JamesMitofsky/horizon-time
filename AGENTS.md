# AGENTS.md

Astro site with Svelte 5 islands, deployed to Vercel. Package manager is
**pnpm**.

The site is Horizon Time in three pages: now (`/`) and the planner (`/plan`),
both static, plus an on-demand page for one shared moment (`/shared`) with its
preview image and calendar file (`/shared.png`, `/shared.ics`). Every other
page previews as Horizon Time now where the fetcher is, an image rendered on
demand (`/now.png`). Route paths live in `src/lib/routes.ts`.

Repo invariants are enforced by scripts in `scripts/`, wired into
`.husky/pre-commit` and `pnpm build`. If one fails, fix the code — don't edit the
script to make the error go away unless the rule itself is genuinely wrong.

- `src/components/` — `SitePage.astro` is the shell every page renders
  through; `islands/` holds the now view, the converter and the pieces they
  share (place line, sky), plus the converter's share button.
- `src/lib/` — Horizon Time itself (`horizon-time.ts`), shareable moments
  (`horizon-moment.ts`), their preview image and the current reading's
  (`horizon-moment-image.ts`) and calendar event
  (`horizon-moment-calendar.ts`), and the viewer's location
  (`viewer-location.svelte.ts`; on the server, `request-location.ts`).
- `src/dev/` — pages injected only under `astro dev`
  (`src/integrations/dev-tools.mjs`).
- Raster images must be `.webp`; `scripts/check-webp-images.mjs` gates it.
