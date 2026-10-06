# AGENTS.md

Astro site with Svelte 5 islands. Package manager is **pnpm**.

Repo invariants are enforced by scripts in `scripts/`, wired into
`.husky/pre-commit` and `pnpm build`. If one fails, fix the code — don't edit the
script to make the error go away unless the rule itself is genuinely wrong.

## `src/components/isolated/` is quarantined

That directory holds code lifted from **other projects**, kept only so the UX
Playground page can show it off. It is not site code. Two rules, enforced by
`scripts/check-isolated-imports.mjs`:

- A snippet may import only from its own `isolated/<source-project>/`
  subdirectory or from an npm package. Never `@/...`, never a sibling project's
  subdirectory. Copy helpers in rather than importing across the boundary —
  duplication between snippet projects is intended.
- Only pages under `src/pages/ux-playground` may import from `isolated/`. If site
  code wants a snippet, move it out into `src/components/` instead of importing
  it in place.

Full detail: `src/components/isolated/README.md`.

## Everything else

- `src/components/` — site components. `islands/` holds the interactive Svelte
  ones plus their `.astro` wrappers.
- `src/lib/` — shared logic for the site. Off-limits to isolated snippets.
- `posts/` — content. `scripts/validate-posts.mjs` gates it.
- Raster images must be `.webp`; `scripts/check-webp-images.mjs` gates it.
