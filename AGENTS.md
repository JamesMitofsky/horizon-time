# AGENTS.md

A monorepo for Horizon Time. Package manager is **pnpm**, as a workspace rooted
here; each project has its own `AGENTS.md` with what's specific to it.

- `apps/web/` — the site: Astro with Svelte 5 islands, deployed to Vercel with
  `apps/web` as the project's Root Directory.
- `scripts/` — checks that hold across the whole repository, run by
  `pnpm check`.

Tooling that spans projects lives at the root: Prettier, Husky, `.nvmrc` and the
lockfile. Root scripts (`pnpm dev`, `pnpm build`, …) forward to the site.

Repo invariants are enforced by scripts in `scripts/`, wired into
`.husky/pre-commit` and `pnpm build`. If one fails, fix the code — don't edit the
script to make the error go away unless the rule itself is genuinely wrong.
