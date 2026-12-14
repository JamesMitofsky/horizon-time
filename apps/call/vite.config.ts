import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The client lives in src/client and builds to dist/client, which the
// Worker serves as static assets (wrangler.jsonc). In development Vite
// serves the client and passes /api, WebSockets included, to `wrangler dev`.
export default defineConfig({
  root: "src/client",
  plugins: [react()],
  build: { outDir: "../../dist/client", emptyOutDir: true },
  server: {
    port: 5173,
    proxy: { "/api": { target: "http://127.0.0.1:8787", ws: true } },
  },
});
