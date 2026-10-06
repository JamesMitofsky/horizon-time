# Isolated components

Code in this directory is **not part of the site**. It is a UX Playground
exhibit: snippets lifted out of other projects and parked here so the UX
Playground can render them. Nothing here participates in how the blog works.

## Layout

One subdirectory per source project. The directory name says where the code came
from, not what it does:

```
isolated/
  README.md
  coffee-app/            # UI primitives lifted from the coffee app
    Cup.svelte
  relationship-map/      # graph pieces lifted from the relationship map app
    NodeCard.svelte
```

Anything that isn't a per-project subdirectory (or this README) is a mistake —
snippets never sit loose at the root.

## The two rules

**Snippets don't reach out.** A file in `coffee-app/` may import from
`coffee-app/` or from an npm package. That's it. No `@/lib/...`, no
`../../BlurImage.astro`, no borrowing from `relationship-map/`. If a snippet
needs a helper, copy the helper into its own subdirectory. Duplication between
subdirectories is correct here — each one is a standalone artifact, and they are
allowed to drift.

**The site doesn't reach in.** Only pages under `src/pages/ux-playground` may import
from this directory. If real site code starts wanting a snippet, that's the
signal to promote it: move it out into `src/components/` proper and treat it as
site code from then on.

Both directions are checked by `scripts/check-isolated-imports.mjs`, which runs
on pre-commit and during `pnpm build`. The allowlist of importers lives in that
script.

## Adding a snippet

1. `mkdir src/components/isolated/<source-project>` if it doesn't exist.
2. Drop the files in, along with any helper they depend on.
3. Strip the imports that point back at the original project — inline or copy
   whatever they pulled in.
4. Note the origin at the top of the file (repo, what it did there) so the
   UX Playground has something true to say about it.

## Caveats

- Global styling still applies. Tailwind classes and anything in
  `src/styles` reach these components; the boundary is about module imports, not
  CSS.
- The checker reads import specifiers as text. `import.meta.glob` and other
  dynamically-built paths slip past it — don't use them to cross the boundary.
