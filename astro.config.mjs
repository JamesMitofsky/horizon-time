// @ts-check
import { defineConfig } from "astro/config";
import { unified } from "@astrojs/markdown-remark";
import svelte from "@astrojs/svelte";
import react from "@astrojs/react";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import vercel from "@astrojs/vercel";
import pagefind from "astro-pagefind";
import icon from "astro-icon";
import rehypeHighlight from "rehype-highlight";
import tailwindcss from "@tailwindcss/vite";
import checkLinks from "./src/integrations/check-links.mjs";
import normalizeIcons from "./src/integrations/normalize-icons.mjs";
import lqip from "./src/integrations/lqip.mjs";
import devTools from "./src/integrations/dev-tools.mjs";
import { createRequire } from "node:module";
import { MOMENT_PATH } from "./src/lib/horizon-moment.ts";

// Satori, which draws the Horizon Time share images, shapes text with
// harfbuzzjs, and harfbuzzjs reads its `hb.wasm` off disk from a path it builds
// at runtime — which the function's file tracing can't follow, so the file is
// left out and every image request aborts in production while working in dev.
// Resolved through satori itself rather than written as a path, so it tracks
// whichever harfbuzzjs satori depends on and wherever pnpm puts it.
const require = createRequire(import.meta.url);
const harfbuzzWasm = createRequire(require.resolve("satori")).resolve(
  "harfbuzzjs/hb.wasm",
);

// https://astro.build/config
export default defineConfig({
  site: "https://jamesm.world",
  output: "static",
  server: {
    // The dev server rejects any request whose Host header it doesn't
    // recognise — a DNS-rebinding guard, since a hostile page can point a
    // domain it controls at 127.0.0.1 and read the responses through the
    // browser. Raw IPs are exempt; the mDNS name this Mac advertises is not,
    // so it has to be named. Listed explicitly rather than `true`, which would
    // turn the guard off wholesale.
    //
    // Belongs here rather than under `vite`, even though the block is Vite's
    // and its error message names vite.config.js: Astro feeds this key into
    // the Vite server it wraps, but `astro preview` runs Astro's own server
    // with no Vite involved and reads the same key. Under `vite` it would work
    // in dev and quietly stop working in preview.
    //
    // Local only either way — production is static files on Vercel, with no
    // Astro server to bind.
    allowedHosts: ["mit-mac-paddy-whack.local"],
  },
  adapter: vercel({ includeFiles: [harfbuzzWasm] }),
  // React is here for the UX Playground only: its exhibits are snippets lifted
  // out of other projects (src/components/isolated/README.md), and one of those
  // projects is React. Rendering it as React means the exhibit is the code that
  // shipped rather than a translation of it. Nothing in the site proper is
  // React, and nothing should become React — the renderer costs nothing on the
  // pages that don't use it, since Astro only ships an island's runtime to the
  // pages that mount one.
  // `icon()` reads from the installed `@iconify-json/*` packages, so icons are
  // resolved off disk at build time rather than fetched from Iconify's API —
  // no network in the build, and the set is version-pinned in the lockfile.
  // `normalizeIcons()` runs first: it cleans src/assets/icons in place so the
  // hand-drawn SVGs survive a round-trip through a vector editor, and nothing
  // downstream reads them until it has.
  integrations: [
    normalizeIcons(),
    icon(),
    svelte(),
    react(),
    mdx(),
    // The Horizon Time moment page only means something with a moment in its
    // query, and with one it names the converter as canonical — so on its own
    // it is a duplicate of that page, not a page to list.
    sitemap({
      filter: (page) =>
        new URL(page).pathname.replace(/\/$/, "") !== MOMENT_PATH,
    }),
    pagefind(),
    checkLinks(),
    devTools(),
  ],
  build: {
    // Shipping the site's CSS as a <link> costs a render-blocking round trip on
    // first paint. Inline it instead: repeat visitors are covered by the HTML
    // cache, and in-site navigation goes through <ClientRouter /> rather than
    // a fresh document load. Paired with `cssCodeSplit: false` below, which
    // is what makes the inlined <style> survive those navigations.
    inlineStylesheets: "always",
  },
  prefetch: {
    // <ClientRouter /> turns prefetching on by default but only on hover, which
    // buys ~200ms. Prefetch on viewport entry instead: the article lists are the
    // main navigation surface, so a link scrolled into view is a genuine signal.
    // Astro schedules these in requestIdleCallback and skips them entirely under
    // Save-Data or a 2g effectiveType, so it degrades on the connections that
    // would be hurt by it.
    prefetchAll: true,
    defaultStrategy: "viewport",
  },
  vite: {
    plugins: [tailwindcss(), lqip()],
    build: {
      // One stylesheet for the whole site rather than one per page. Vite's
      // default splits CSS by page, so a page that uses a component nobody
      // else does — Playground with its exhibits, Me with the Polaroid — gets
      // a stylesheet of its own, while the three route lists happen to share
      // one. Each page's sheet is inlined as a <style>, and ClientRouter
      // keeps a head <style> across a navigation only when its text is
      // identical in the next page: between two pages with different sheets
      // it drops the old one and appends the new.
      //
      // That swap is what made the nav flicker into and out of Playground and
      // Me. The dropped sheet carries Tailwind's `@layer` statement, and when
      // a sheet with layer rules is removed rather than appended, Chromium
      // treats the whole cascade as changed — every at-rule registry is
      // rebuilt, the font-face cache included (StyleEngine::ApplyRuleSetChanges
      // in blink/renderer/core/css/style_engine.cc). Bitter and Mulish are
      // declared afresh and re-resolved, and with fontsource's
      // `font-display: swap` the nav labels, the Explore pill and the page
      // title can paint a frame in the fallback serif before the real faces
      // come back. Moving the @font-face rules to their own persisted <style>
      // was tried and does not help: the rebuild is triggered by the layer
      // change, not by where the faces are declared.
      //
      // With one sheet the inlined <style> is byte-identical on every route,
      // so the router persists it and the active stylesheet set never changes
      // during a navigation — no cascade rebuild, no font re-resolution, and
      // no full style recalc either. The cost is that every page carries the
      // CSS only some pages use: the sheet is ~137 KB where a route list's
      // was ~89 KB and Playground's ~98 KB, about 4 KB more per page once
      // compressed. That figure holds only while the big optional stylesheets
      // stay out of the graph — MapLibre's ~70 KB is linked at runtime from
      // the map island (lib/maplibre-css.ts) for exactly this reason, and a
      // plain CSS import of a library that size would put it on every page.
      cssCodeSplit: false,
      // Without a stated floor, esbuild reads a vendor-prefixed property and its
      // standard twin as one property and keeps only whichever it sees last —
      // deleting the other from the build. Nothing catches it: the source has
      // both, and the dev server doesn't minify, so the loss exists only in the
      // built artifact. Naming the browsers keeps both and lets esbuild add the
      // prefixes this floor needs that the source omits — which also repairs
      // Tailwind's own `backdrop-blur-*` / `select-*` / `mask-*` output, where
      // the standard property comes last and the `-webkit-` half would
      // otherwise be stripped.
      //
      // Safari 15 is the binding one: it only learned unprefixed
      // `backdrop-filter` in 18, so it is what keeps `-webkit-backdrop-filter`
      // in the bundle.
      cssTarget: ["chrome110", "firefox115", "safari15", "edge110"],
    },
  },
  markdown: {
    // Astro has GFM + heading-slug IDs built in. Keep syntax highlighting on
    // rehype-highlight (matches the existing highlight.css) instead of Shiki.
    processor: unified({ rehypePlugins: [rehypeHighlight] }),
    syntaxHighlight: false,
  },
  redirects: {
    // The two halves of one swap: the blog index moved off the root to /posts
    // and the "Me" page took its place, so /about is where the root's content
    // used to answer from. Both old URLs keep resolving.
    "/about": "/",
    "/resources": "/stuff",
    "/resources/[slug]": "/stuff/[slug]",
    "/lists": "/stuff",
    "/lists/[slug]": "/stuff/[slug]",
    "/brewing": { status: 301, destination: "/drafts" },
    "/brewing/[slug]": { status: 301, destination: "/drafts/[slug]" },
    "/steeping": { status: 301, destination: "/drafts" },
    "/steeping/[slug]": { status: 301, destination: "/drafts/[slug]" },
    "/strava": {
      status: 302,
      destination: "https://www.strava.com/athletes/18429685",
    },
    "/linkedin": {
      status: 302,
      destination: "https://www.linkedin.com/in/jamesmit",
    },
    "/betsy-strava": {
      status: 302,
      destination:
        "https://drive.google.com/file/d/1rrLI0akY-j4eDS600KVL9xnWTKZbacqS",
    },
  },
});
