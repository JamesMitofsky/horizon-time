// @ts-check
import svelte from "@astrojs/svelte";
import { defineConfig } from "astro/config";

// The client is a static Astro site with Svelte islands. It builds to
// dist/client, which the Worker serves as static assets (wrangler.jsonc),
// so page loads never run the Worker. In development Astro serves the pages
// and passes /api, WebSockets included, to `wrangler dev`.
export default defineConfig({
  srcDir: "./src/client",
  outDir: "./dist/client",
  // `room.html` rather than `room/index.html`, so `/room` is the page itself
  // and not a redirect to `/room/`.
  build: { format: "file" },
  integrations: [svelte()],
  server: { port: 5173 },
  vite: {
    plugins: [roomRewrite()],
    server: {
      proxy: { "/api": { target: "http://127.0.0.1:8787", ws: true } },
    },
  },
});

/**
 * `public/_redirects` shows the room page at every room's address once
 * deployed, and so does `wrangler dev`. Astro's dev server doesn't read that
 * file, so this does the same for it.
 * @returns {import("vite").Plugin}
 */
function roomRewrite() {
  return {
    name: "call:room-rewrite",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const [path, query] = (req.url ?? "").split(/(?=\?)/);
        if (/^\/r\/[^/]+$/.test(path ?? "")) req.url = `/room${query ?? ""}`;
        next();
      });
    },
  };
}
