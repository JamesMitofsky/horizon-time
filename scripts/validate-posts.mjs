// Fail the build (and the pre-commit hook) when a post won't reach the site.
//
// Two failure modes, both handled here:
//
//   1. LOUD  — malformed frontmatter: an unquoted `title: Foo: bar`, a missing
//      title, `tags` as a string instead of a list. Astro's content collections
//      already throw on these, so we just run `astro sync` and let it speak.
//
//   2. SILENT — a post that parses fine but is never loaded: saved as `.md`
//      instead of `.mdx`, or dropped into a directory that isn't wired up as a
//      collection in src/content.config.ts. Astro says nothing; the post simply
//      never appears on the site. We catch these by diffing the files on disk
//      against the entries `astro sync` actually loaded.
//
// The disk-vs-loaded diff is deliberately not a copy of the frontmatter schema —
// a mirrored schema drifts out of sync with src/content.config.ts. The content
// layer's own output is the source of truth.
//
//   node scripts/validate-posts.mjs
import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Directories that hold posts. Every content file under these must end up in a
// collection — anything that doesn't is an orphan.
const POST_ROOTS = ["posts", "unlisted"];

// Files that live alongside posts but aren't posts.
const NOT_A_POST = new Set([".gitkeep"]);

// Astro writes the content store to the cache dir (node_modules/.astro) for
// `astro sync` and builds, and to .astro only while the dev server is running.
// Read whichever `astro sync` just wrote — never a stale copy left by dev.
const STORE_CANDIDATES = [
  path.join(ROOT, "node_modules", ".astro", "data-store.json"),
  path.join(ROOT, ".astro", "data-store.json"),
];

function resolveStore() {
  const present = STORE_CANDIDATES.filter(fs.existsSync);
  if (present.length === 0) return null;
  return present.sort(
    (a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs,
  )[0];
}

// 1. Let Astro parse and schema-check everything. Throws on bad YAML or a
//    frontmatter field that violates the collection schema.
try {
  execFileSync(path.join(ROOT, "node_modules", ".bin", "astro"), ["sync"], {
    cwd: ROOT,
    stdio: "inherit",
  });
} catch {
  console.error("\nPost validation failed — see the astro sync error above.\n");
  process.exit(1);
}

// 2. Collect the file paths astro sync actually loaded. The store is a
//    devalue-flattened blob, so walk every string rather than assume a shape.
function loadedFilePaths(storePath) {
  const store = JSON.parse(fs.readFileSync(storePath, "utf8"));
  const found = new Set();
  const seen = new Set();
  (function walk(value) {
    if (typeof value === "string") {
      if (/\.mdx?$/.test(value)) found.add(value);
      return;
    }
    if (value && typeof value === "object") {
      if (seen.has(value)) return;
      seen.add(value);
      for (const key of Object.keys(value)) walk(value[key]);
    }
  })(store);
  return found;
}

const store = resolveStore();

if (!store) {
  console.error(
    [
      "",
      "astro sync wrote no content store. Looked in:",
      ...STORE_CANDIDATES.map((file) => `  ${path.relative(ROOT, file)}`),
      "If Astro moved the store, fix scripts/validate-posts.mjs before trusting it.",
      "",
    ].join("\n"),
  );
  process.exit(1);
}

let loaded;
try {
  loaded = loadedFilePaths(store);
} catch (error) {
  console.error(
    `\nCould not read ${path.relative(ROOT, store)} — ${error.message}\n`,
  );
  process.exit(1);
}

// A validator that passes because it found nothing is worse than no validator.
if (loaded.size === 0) {
  console.error(
    [
      "",
      `No loaded posts found in ${path.relative(ROOT, store)}.`,
      "Either every post is broken, or the store format changed and this check",
      "is no longer reading it. Fix scripts/validate-posts.mjs before trusting it.",
      "",
    ].join("\n"),
  );
  process.exit(1);
}

// 3. Walk the post directories and flag anything Astro didn't pick up.
function contentFiles(dir, acc = []) {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) return acc;
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    if (NOT_A_POST.has(entry.name)) continue;
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) contentFiles(rel, acc);
    else acc.push(rel);
  }
  return acc;
}

const orphans = POST_ROOTS.flatMap((root) => contentFiles(root)).filter(
  (file) => !loaded.has(file),
);

if (orphans.length > 0) {
  console.error(
    `\n${orphans.length} post file(s) exist on disk but are not loaded by any collection —\nthey will silently not render:\n`,
  );
  for (const file of orphans) {
    const reason =
      path.extname(file) !== ".mdx"
        ? "not .mdx — the glob loader only matches **/*.mdx"
        : "no collection covers this directory";
    console.error(`  ${file}\n    ${reason}`);
  }
  console.error(
    [
      "",
      "Fix by renaming the file to .mdx, or by registering its directory as a",
      "collection in src/content.config.ts (and adding a route that renders it).",
      "If the file is intentionally not published, move it out of posts/ and",
      "unlisted/ — or add its name to NOT_A_POST in scripts/validate-posts.mjs.",
      "",
    ].join("\n"),
  );
  process.exit(1);
}

console.log(`Validated ${loaded.size} posts — frontmatter OK, none orphaned.`);
