import { fileURLToPath } from "node:url";

const DEV_PATH = "/dev";
const devDir = fileURLToPath(new URL("../dev/", import.meta.url));

// Pages for working on the site rather than reading it. Injected only under
// `astro dev`, so a production build has no route to them at all. A dev-only
// page that checked the environment and 404'd would still be built, bundled
// and deployed, waiting for the check to be wrong.
//
// The build then checks that this held: it fails if any route it is about to
// emit lives under /dev or renders a file from src/dev — whether the injection
// above stopped checking the command, or a page was dropped in src/pages/dev.
// Read from the build's own route table rather than its output files, so it
// covers static pages and on-demand functions alike.
export default function devTools() {
  let command;
  let root;
  return {
    name: "dev-tools",
    hooks: {
      "astro:config:setup": (options) => {
        command = options.command;
        root = options.config.root;
        if (command !== "dev") return;
        // How a shared Horizon Time moment previews in chat apps.
        options.injectRoute({
          pattern: `${DEV_PATH}/og-preview`,
          entrypoint: new URL("../dev/og-preview.astro", import.meta.url),
          prerender: false,
        });
      },
      "astro:routes:resolved": ({ routes }) => {
        if (command !== "build") return;
        const leaked = routes.filter(
          (route) =>
            route.pattern === DEV_PATH ||
            route.pattern.startsWith(`${DEV_PATH}/`) ||
            fileURLToPath(new URL(route.entrypoint, root)).startsWith(devDir),
        );
        if (leaked.length === 0) return;
        throw new Error(
          `Dev-only routes would ship in this build:\n${leaked
            .map((route) => `  ${route.pattern} (${route.entrypoint})`)
            .join("\n")}\nThey belong behind src/integrations/dev-tools.mjs, ` +
            "which adds them only under `astro dev`.",
        );
      },
    },
  };
}
