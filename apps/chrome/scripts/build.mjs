/**
 * Builds the extension into `dist/`, ready to load unpacked or to zip for the
 * Chrome Web Store:
 *
 *   node scripts/build.mjs              # dist/
 *   node scripts/build.mjs --zip        # and build/horizon-time-chrome-<version>.zip
 *   node scripts/build.mjs --out <dir>  # <dir> instead of dist/
 *
 * Each script is bundled whole with `@horizon-time/core`, the specification
 * itself rather than a port, since an extension runs the same JavaScript the
 * site does. Content scripts can't be modules, so every bundle is an IIFE.
 *
 * The icons are the site's favicon (`apps/web/public/favicon.svg`), rendered
 * to PNG here because Chrome reads no other format for them and the
 * repository keeps no PNG it doesn't have to. The manifest's version is
 * this package's.
 *
 * Reaching Google Calendar's API needs an OAuth client of the "Chrome
 * Extension" type, registered for the extension's ID, which only its key
 * keeps the same from one install to another. Both come from the
 * environment, so neither is in the repository:
 *
 *   HORIZON_OAUTH_CLIENT_ID   the client's ID
 *   HORIZON_EXTENSION_KEY     the public key the client was registered for
 *
 * With both, the manifest gets `identity`, the client and the key, and the
 * event sheet saves through the API and keeps events to the sun. Without
 * them it has none of that: the sheet opens Calendar's own editor filled in
 * instead, and nothing is kept.
 *
 * The end-to-end test builds with HORIZON_E2E_API, the address of its fake
 * of the API, which also stands a fixed token in for Chrome's sign-in. It
 * builds into a directory of its own with `--out`, so `dist/` is never a
 * build that talks to a server that's gone, and such a build is never
 * zipped.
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
const outAt = process.argv.indexOf("--out");
const DIST =
  outAt === -1
    ? path.join(ROOT, "dist")
    : path.resolve(process.argv[outAt + 1] ?? "");
if (outAt !== -1 && !process.argv[outAt + 1])
  throw new Error("--out needs a directory");
if (process.env.HORIZON_E2E_API && process.argv.includes("--zip"))
  throw new Error("A build for the end-to-end test is never packaged");
const FAVICON = path.join(ROOT, "../web/public/favicon.svg");
const ICON_SIZES = [16, 32, 48, 128];

const { version } = JSON.parse(
  readFileSync(path.join(ROOT, "package.json"), "utf8"),
);

rmSync(DIST, { recursive: true, force: true });
mkdirSync(path.join(DIST, "icons"), { recursive: true });

const clientId = process.env.HORIZON_OAUTH_CLIENT_ID ?? "";
const extensionKey = process.env.HORIZON_EXTENSION_KEY ?? "";
const e2eApi = process.env.HORIZON_E2E_API ?? "";
if (Boolean(clientId) !== Boolean(extensionKey))
  throw new Error(
    "HORIZON_OAUTH_CLIENT_ID and HORIZON_EXTENSION_KEY go together: the client is registered for the key's extension ID.",
  );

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
  // The sheet's stylesheet goes into its shadow root, as text.
  loader: { ".css": "text" },
  define: {
    __API_BASE__: JSON.stringify(
      e2eApi || "https://www.googleapis.com/calendar/v3",
    ),
    __E2E_TOKEN__: JSON.stringify(e2eApi ? "e2e-token" : ""),
  },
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
const calendarAccess = clientId
  ? {
      key: extensionKey,
      permissions: [...manifest.permissions, "identity"],
      oauth2: {
        client_id: clientId,
        scopes: ["https://www.googleapis.com/auth/calendar.events.owned"],
      },
    }
  : {};
writeFileSync(
  path.join(DIST, "manifest.json"),
  `${JSON.stringify({ ...manifest, ...calendarAccess, version }, null, 2)}\n`,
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
const shown = path.relative(process.cwd(), DIST);
console.log(
  `Built Sunful Timekeeping for Google Calendar ${version} into ${shown.startsWith("..") ? DIST : shown || "."}/`,
);
