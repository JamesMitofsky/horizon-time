import type { ImageMetadata } from "astro";

// Post/frontmatter images are authored (and uploaded by Decap CMS) as bare
// filenames or root-relative paths. To let `<Image>` optimize them at build
// time they must be ESM assets under src/assets, so we eagerly import every
// asset and resolve a stored path to its processed ImageMetadata by basename.
const assets = import.meta.glob<{ default: ImageMetadata }>(
  "/src/assets/**/*.{webp,png,jpg,jpeg,avif,gif}",
  { eager: true },
);

const byBasename = new Map<string, ImageMetadata>();
for (const [path, mod] of Object.entries(assets)) {
  const basename = path.split("/").pop();
  if (basename) byBasename.set(basename, mod.default);
}

/**
 * Resolve a frontmatter/markdown image reference (bare filename or
 * root-relative path) to its optimized ImageMetadata, or undefined when the
 * asset isn't a known local image (e.g. a remote URL).
 */
export function resolveImage(src: string): ImageMetadata | undefined {
  if (/^https?:\/\//.test(src)) return undefined;
  const basename = src.split("/").pop();
  return basename ? byBasename.get(basename) : undefined;
}

// Astro attaches the original file's absolute path as a non-enumerable `fsPath`
// on every ESM-imported image (astro/dist/assets/utils/node.js + the build-time
// proxy). We read it with sharp to generate the placeholder — no cwd assumption.
type WithFsPath = ImageMetadata & { fsPath?: string };

// Build-time cache of the tiny blurred data-URI placeholders (LQIP), keyed by
// source path. Storing the in-flight promise dedupes concurrent encodes so each
// image is processed by sharp at most once per build.
const lqipCache = new Map<string, Promise<string>>();

async function encodeLqip(fsPath: string): Promise<string> {
  const { default: sharp } = await import("sharp");
  const buffer = await sharp(fsPath)
    .resize(24, 24, { fit: "inside" })
    .webp({ quality: 40 })
    .toBuffer();
  return `data:image/webp;base64,${buffer.toString("base64")}`;
}

/**
 * Generate a tiny blurred base64 placeholder (LQIP) for a local image, used to
 * paint a blurred preview before the sharp image decodes. Returns undefined when
 * the image has no local source (e.g. a remote URL). Build-time only (sharp is
 * Node-only).
 */
export function getLqip(
  image: ImageMetadata | undefined,
): Promise<string | undefined> {
  const fsPath = (image as WithFsPath | undefined)?.fsPath;
  if (!fsPath) return Promise.resolve(undefined);
  let pending = lqipCache.get(fsPath);
  if (!pending) {
    pending = encodeLqip(fsPath);
    lqipCache.set(fsPath, pending);
  }
  return pending;
}
