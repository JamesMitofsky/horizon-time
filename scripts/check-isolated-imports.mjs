// Enforce the quarantine around src/components/isolated — the UX Playground
// snippets lifted out of other projects. Two rules, both one-directional:
//
//   1. Outbound: a snippet may only import from its own project subdirectory
//      (src/components/isolated/<project>/**) or from an npm package. No "@/"
//      alias, no reaching into the site's components/lib, no borrowing from a
//      sibling snippet project. Each snippet stays a self-contained artifact.
//   2. Inbound: only the UX Playground pages may import a snippet. The rest of the
//      site must not depend on showcase code.
//
//   node scripts/check-isolated-imports.mjs
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const ISOLATED = "src/components/isolated";

// Repo-relative path prefixes allowed to import a snippet. Keep this list tiny —
// every entry is a place showcase code leaks into the real site.
const ALLOWED_IMPORTERS = ["src/pages/playground"];

// Files that live at the isolated root rather than inside a project subdirectory.
const ROOT_FILES = new Set(["README.md"]);

const SOURCE_EXTENSIONS = new Set([
  ".astro",
  ".svelte",
  ".ts",
  ".js",
  ".mjs",
  ".tsx",
  ".jsx",
]);

// Pragmatic specifier extraction: `from "x"`, `import "x"`, `import("x")`.
const SPECIFIER_PATTERNS = [
  /\bfrom\s*["']([^"']+)["']/g,
  /\bimport\s*\(\s*["']([^"']+)["']/g,
  /\bimport\s+["']([^"']+)["']/g,
];

// Walk the working tree rather than the git index, so a snippet that hasn't been
// staged yet is still checked.
function sourceTree(dir = "src") {
  return fs
    .readdirSync(path.join(ROOT, dir), { withFileTypes: true })
    .flatMap((entry) => {
      if (entry.name.startsWith(".")) return [];
      const child = path.posix.join(dir, entry.name);
      return entry.isDirectory() ? sourceTree(child) : [child];
    });
}

function specifiers(file) {
  const source = fs.readFileSync(path.join(ROOT, file), "utf8");
  const found = new Set();
  for (const pattern of SPECIFIER_PATTERNS) {
    for (const match of source.matchAll(pattern)) found.add(match[1]);
  }
  return [...found];
}

// Repo-relative posix path a specifier points at, or null when it resolves to an
// npm package rather than somewhere in this repo.
function resolveSpecifier(spec, fromFile) {
  if (spec.startsWith("@/")) return path.posix.join("src", spec.slice(2));
  if (spec.startsWith("."))
    return path.posix.normalize(
      path.posix.join(path.posix.dirname(fromFile), spec),
    );
  return null;
}

// "src/components/isolated/coffee-app/Button.svelte" -> "coffee-app"
function projectOf(file) {
  return file.slice(ISOLATED.length + 1).split("/")[0];
}

const violations = [];
const files = sourceTree();

for (const file of files) {
  const inIsolated = file.startsWith(`${ISOLATED}/`);
  const relative = inIsolated ? file.slice(ISOLATED.length + 1) : "";

  if (inIsolated && !relative.includes("/") && !ROOT_FILES.has(relative)) {
    violations.push({
      file,
      detail: `sits at the ${ISOLATED} root — snippets must live in a per-source-project subdirectory, e.g. ${ISOLATED}/coffee-app/${relative}`,
    });
    continue;
  }

  if (!SOURCE_EXTENSIONS.has(path.extname(file))) continue;

  for (const spec of specifiers(file)) {
    const target = resolveSpecifier(spec, file);
    if (target === null) continue; // npm package

    if (inIsolated) {
      const own = `${ISOLATED}/${projectOf(file)}/`;
      if (!target.startsWith(own)) {
        violations.push({
          file,
          detail: `imports "${spec}" — a snippet may only import from ${own} or from an npm package`,
        });
      }
      continue;
    }

    if (target.startsWith(`${ISOLATED}/`)) {
      const allowed = ALLOWED_IMPORTERS.some((prefix) =>
        file.startsWith(prefix),
      );
      if (!allowed) {
        violations.push({
          file,
          detail: `imports "${spec}" — only the Playground page may import showcase snippets`,
        });
      }
    }
  }
}

if (violations.length > 0) {
  console.error(
    `\nIsolated-component boundary broken — found ${violations.length}:\n`,
  );
  for (const { file, detail } of violations)
    console.error(`  ${file}\n    ${detail}`);
  console.error(
    [
      "",
      `${ISOLATED} holds code lifted from other projects purely to show it off.`,
      "It is quarantined in both directions: snippets stay self-contained, and the",
      "real site never depends on them.",
      "",
      "Fixes, in order of preference:",
      "  - Copy what the snippet needs into its own project subdirectory.",
      "  - If the site wants the code for real, move it out of isolated/ entirely.",
      "  - If a new page legitimately renders snippets, add its path prefix to",
      "    ALLOWED_IMPORTERS in scripts/check-isolated-imports.mjs.",
      "",
      `See ${ISOLATED}/README.md.`,
      "",
    ].join("\n"),
  );
  process.exit(1);
}

console.log("Isolated components stay isolated.");
