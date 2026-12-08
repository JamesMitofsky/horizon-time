/**
 * Builds the extension into `dist/`, ready to load unpacked or to zip for the
 * Chrome Web Store:
 *
 *   node scripts/build.mjs          # dist/
 *   node scripts/build.mjs --zip    # and build/horizon-time-chrome-<version>.zip
 *
 * Each script is bundled whole with `@horizon-time/core`, the specification
 * itself rather than a port, since an extension runs the same JavaScript the
 * site does. Content scripts can't be modules, so every bundle is an IIFE.
 *
 * The icons are the site's favicon (`apps/web/public/favicon.svg`), rendered
 * to PNG here because Chrome reads no other format for them and the
 * repository keeps no PNG it doesn't have to. The manifest's version is
 * this package's.
 */
import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");
const DIST = path.join(ROOT, "dist");
const FAVICON = path.join(ROOT, "../web/public/favicon.svg");
const ICON_SIZES = [16, 32, 48, 128];

const { version } = JSON.parse(
  readFileSync(path.join(ROOT, "package.json"), "utf8"),
);

rmSync(DIST, { recursive: true, force: true });
mkdirSync(path.join(DIST, "icons"), { recursive: true });

await build({
  entryPoints: ["content", "background", "options", "offscreen", "popup"].map(
    (name) => path.join(SRC, `${name}.ts`),
  ),
  outdir: DIST,
  bundle: true,
  format: "iife",
  target: "chrome116",
  minify: false,
  legalComments: "inline",
  logLevel: "warning",
});

for (const file of [
  "content.css",
  "options.html",
  "options.css",
  "offscreen.html",
  "popup.html",
  "popup.css",
])
  cpSync(path.join(SRC, file), path.join(DIST, file));

const manifest = JSON.parse(
  readFileSync(path.join(SRC, "manifest.json"), "utf8"),
);
writeFileSync(
  path.join(DIST, "manifest.json"),
  `${JSON.stringify({ ...manifest, version }, null, 2)}\n`,
);

const svg = readFileSync(FAVICON);
await Promise.all(
  ICON_SIZES.map((size) =>
    sharp(svg, { density: Math.ceil((72 * size) / 32) * 2 })
      .resize(size, size)
      .png()
      .toFile(path.join(DIST, "icons", `icon-${size}.png`)),
  ),
);

if (process.argv.includes("--zip")) {
  const out = path.join(ROOT, "build", `horizon-time-chrome-${version}.zip`);
  mkdirSync(path.dirname(out), { recursive: true });
  rmSync(out, { force: true });
  execFileSync("zip", ["-qr", out, "."], { cwd: DIST, stdio: "inherit" });
  console.log(`Packaged ${path.relative(process.cwd(), out)}`);
}
console.log(`Built Horizon Time for Google Calendar ${version} into dist/`);
