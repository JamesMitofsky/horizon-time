// Local development: the Worker under `wrangler dev` on :8787 and the
// client under Astro's dev server on :5173, which passes /api (WebSockets
// included) to the Worker. Open http://localhost:5173.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (!existsSync(join(root, ".dev.vars"))) {
  console.error(
    "Copy .dev.vars.example to .dev.vars and fill it in first (README.md, Local development).",
  );
  process.exit(1);
}
// wrangler refuses to start without its assets directory; Astro serves
// the client in development, so an empty one does.
mkdirSync(join(root, "dist/client"), { recursive: true });

const bin = (name) => join(root, "node_modules/.bin", name);
const children = [
  spawn(bin("wrangler"), ["dev", "--env", "", "--port", "8787"], {
    cwd: root,
    stdio: "inherit",
  }),
  // Astro moves its dev server into the background when it thinks an AI
  // agent started it, which would end this child at once and, with it,
  // wrangler. `--ignore-lock` keeps it in the foreground, where this script
  // stops it with the rest.
  spawn(bin("astro"), ["dev", "--ignore-lock"], {
    cwd: root,
    stdio: "inherit",
  }),
];
const stop = () => children.forEach((c) => c.kill());
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
for (const c of children) c.on("exit", stop);
