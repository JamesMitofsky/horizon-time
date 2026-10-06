# AGENTS.md

Astro site with Svelte 5 islands, deployed to Vercel. Package manager is
**pnpm**.

The whole site is the Horizon Time converter: one static page (`/`), plus the
on-demand moment page and its preview image (`/moment`, `/moment.png`).

Repo invariants are enforced by scripts in `scripts/`, wired into
`.husky/pre-commit` and `pnpm build`. If one fails, fix the code — don't edit the
script to make the error go away unless the rule itself is genuinely wrong.

- `src/components/` — `ConverterPage.astro` is the page both routes render;
  `islands/` holds the converter and its calendar.
- `src/lib/` — Horizon Time itself (`horizon-time.ts`), shareable moments
  (`horizon-moment.ts`) and their preview image (`horizon-moment-image.ts`).
- `src/dev/` — pages injected only under `astro dev`
  (`src/integrations/dev-tools.mjs`).
- Raster images must be `.webp`; `scripts/check-webp-images.mjs` gates it.
