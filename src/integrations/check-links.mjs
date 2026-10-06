import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Fails the build when an internal <a href> points at a page that was never
// emitted, or at a #anchor that does not exist on the target page. Runs against
// the built HTML, so it covers MDX links, .astro components, and layouts alike.

const SKIP_PREFIX = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\?)/i;

/** Recursively collect every file under `dir`, as paths relative to `dir`. */
const walk = (dir, base = dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full, base) : [path.relative(base, full)];
  });

/** "posts/foo/index.html" -> "/posts/foo"; "robots.txt" -> "/robots.txt" */
const fileToRoute = (rel) => {
  const url = "/" + rel.split(path.sep).join("/");
  if (url.endsWith("/index.html"))
    return url.slice(0, -"/index.html".length) || "/";
  if (url.endsWith(".html")) return url.slice(0, -".html".length);
  return url;
};

/** Astro redirect keys may contain [slug] / [...rest] params. */
const redirectMatcher = (pattern) =>
  new RegExp(
    "^" +
      pattern
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/\\\[\\\.\\\.\\\.[^\\]*\\\]/g, ".+")
        .replace(/\\\[[^\\]*\\\]/g, "[^/]+") +
      "$",
  );

export default function checkLinks() {
  let redirects = [];

  return {
    name: "check-links",
    hooks: {
      "astro:config:done": ({ config }) => {
        redirects = Object.keys(config.redirects ?? {}).map(redirectMatcher);
      },

      "astro:build:done": ({ dir, logger }) => {
        // The Vercel adapter relocates the output in its own build:done hook,
        // so fall back to the places the static files might have landed.
        const candidates = [
          fileURLToPath(dir),
          "dist",
          ".vercel/output/static",
        ];
        const root = candidates.find(
          (d) => fs.existsSync(d) && walk(d).some((f) => f.endsWith(".html")),
        );
        if (!root) {
          logger.warn("no built HTML found — skipping internal link check");
          return;
        }

        const files = walk(root);
        const routes = new Set(files.map(fileToRoute));
        const anchors = new Map(); // route -> Set of element ids

        const htmlFiles = files.filter((f) => f.endsWith(".html"));
        for (const rel of htmlFiles) {
          const html = fs.readFileSync(path.join(root, rel), "utf8");
          anchors.set(
            fileToRoute(rel),
            new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])),
          );
        }

        const broken = [];
        for (const rel of htmlFiles) {
          const from = fileToRoute(rel);
          const html = fs.readFileSync(path.join(root, rel), "utf8");

          for (const [, raw] of html.matchAll(/<a\s[^>]*href="([^"]+)"/gi)) {
            if (SKIP_PREFIX.test(raw)) continue;

            const [rawPath, hash] = raw.split("#");
            const target = decodeURI(rawPath).replace(/\/$/, "") || "/";

            if (!routes.has(target)) {
              if (redirects.some((r) => r.test(target))) continue;
              broken.push(`${from} -> ${raw} (no such page)`);
              continue;
            }
            if (hash && !anchors.get(target)?.has(decodeURI(hash))) {
              broken.push(`${from} -> ${raw} (no such anchor)`);
            }
          }
        }

        if (broken.length) {
          throw new Error(
            `Broken internal links (${broken.length}):\n  ` +
              broken.join("\n  "),
          );
        }
        logger.info(
          `checked internal links across ${htmlFiles.length} pages — all OK`,
        );
      },
    },
  };
}
