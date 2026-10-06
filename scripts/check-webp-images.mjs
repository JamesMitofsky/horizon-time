// Fail the build (and the pre-commit hook) when a raster image that isn't .webp
// is added to the repo. Vector (.svg) and the platform-mandated icons below are
// exempt — everything else a page renders should be webp.
//
//   node scripts/check-webp-images.mjs            # all git-tracked images
//   node scripts/check-webp-images.mjs --staged   # only staged images (pre-commit)
import { execFileSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Raster formats we refuse. .svg is vector and stays allowed.
const BANNED = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".bmp",
  ".tiff",
  ".tif",
]);

// Exempt paths — formats mandated by a platform, not by us.
// Matched against the repo-relative posix path.
const EXEMPT = [
  /^public\/icons\//, // PWA manifest icons must be png
  /^public\/favicon\.ico$/, // legacy favicon
  /^public\/og-image\.(jpe?g|png)$/, // some social scrapers still mishandle webp
];

const staged = process.argv.includes("--staged");

function gitFiles() {
  const args = staged
    ? ["diff", "--cached", "--name-only", "--diff-filter=ACMR"]
    : ["ls-files"];
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
}

const offenders = gitFiles().filter((file) => {
  if (!BANNED.has(path.extname(file).toLowerCase())) return false;
  return !EXEMPT.some((pattern) => pattern.test(file));
});

if (offenders.length > 0) {
  const scope = staged ? "Staged" : "Tracked";
  console.error(
    `\n${scope} images must be .webp — found ${offenders.length}:\n`,
  );
  for (const file of offenders) console.error(`  ${file}`);
  console.error(
    [
      "",
      "Convert with sharp or cwebp, e.g.:",
      "",
      `  npx sharp-cli -i ${offenders[0]} -o ${offenders[0].replace(/\.[^.]+$/, ".webp")} -f webp`,
      "",
      "then delete the original and update any references to it.",
      "Post images under src/assets/post-images can be batch-converted with: pnpm images:webp",
      "",
      "If a file genuinely must keep its format, add it to EXEMPT in",
      "scripts/check-webp-images.mjs with a comment explaining why.",
      "",
    ].join("\n"),
  );
  process.exit(1);
}

console.log(
  staged
    ? "No staged non-webp raster images."
    : "All tracked raster images are .webp.",
);
