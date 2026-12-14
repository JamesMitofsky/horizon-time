// @ts-check
import { defineConfig } from "astro/config";
import svelte from "@astrojs/svelte";
import sitemap from "@astrojs/sitemap";
import vercel from "@astrojs/vercel";
import tailwindcss from "@tailwindcss/vite";
import devTools from "./src/integrations/dev-tools.mjs";
import inlineScript from "./src/integrations/inline-script.mjs";
import { createRequire } from "node:module";
import {
  APP_PAGE_REDIRECTS,
  UNLISTED_PAGE_REDIRECTS,
  UNLISTED_PATHS,
} from "./src/lib/routes.ts";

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

// The site's own origin, which canonical URLs, the sitemap and the default
// link-preview image are built on. Read from the Vercel project rather than
// written down: Vercel hands every build the project's production domain — its
// shortest custom domain, or the `.vercel.app` one until there is a custom
// domain — so attaching a domain is the only step, with nothing here to keep in
// step with it. Local builds have no project, and fall back to the dev server.
const productionDomain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const site = productionDomain
  ? `https://${productionDomain}`
  : "http://localhost:4321";

// The browsers the site is built for, naming the floor its CSS is minified
// to (see `cssTarget` below for why one is needed at all) and the one its
// inline scripts are compiled to. Safari 15 is the binding one: it only
// learned unprefixed `backdrop-filter` in 18, so it is what keeps
// `-webkit-backdrop-filter` in the bundle.
const browsers = ["chrome110", "firefox115", "safari15", "edge110"];

// https://astro.build/config
export default defineConfig({
  site,
  output: "static",
  // Pages that have moved, sent on for good (lib/routes). The Vercel adapter
  // writes them into the deployment's own routing, so they answer with a
  // real redirect rather than a page that refreshes itself.
  redirects: { ...APP_PAGE_REDIRECTS, ...UNLISTED_PAGE_REDIRECTS },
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
  integrations: [
    svelte(),
    // Every noindex page is left out: see `UNLISTED_PATHS` for which, and why.
    sitemap({
      filter: (page) =>
        !UNLISTED_PATHS.includes(new URL(page).pathname.replace(/\/$/, "")),
    }),
    devTools(),
  ],
  build: {
    // Shipping the site's CSS as a <link> costs a render-blocking round trip on
    // first paint. The site's stylesheet is small, cheaper to repeat in each
    // page than to fetch once: inline it. Each page's differs a little with
    // the components on it, so navigating swaps one for the other; the fonts
    // are declared apart from it (src/styles/fonts.css) so they aren't swapped
    // with it.
    inlineStylesheets: "always",
  },
  vite: {
    build: {
      // Without a stated floor, esbuild reads a vendor-prefixed property and its
      // standard twin as one property and keeps only whichever it sees last —
      // deleting the other from the build. Nothing catches it: the source has
      // both, and the dev server doesn't minify, so the loss exists only in the
      // built artifact. Naming the browsers keeps both and lets esbuild add the
      // prefixes this floor needs that the source omits — which also repairs
      // Tailwind's own `backdrop-blur-*` / `select-*` / `mask-*` output, where
      // the standard property comes last and the `-webkit-` half would
      // otherwise be stripped.
      cssTarget: browsers,
    },
    plugins: [tailwindcss(), inlineScript({ target: browsers })],
  },
});
