import type { ImageMetadata } from "astro";

// Post/frontmatter images are authored (and uploaded by Decap CMS) as bare
// filenames or root-relative paths. To let `<Image>` optimize them at build
// time they must be ESM assets under src/assets, so we eagerly import every
// asset and resolve a stored path to its processed ImageMetadata by basename.
const assets = import.meta.glob<{ default: ImageMetadata }>(
  "/src/assets/**/*.{webp,png,jpg,jpeg,avif,gif}",
  { eager: true },
);

// The same images' blurred placeholders (LQIP), encoded at build time by the
// `lqip` Vite plugin (src/integrations/lqip.mjs). Same pattern as above, so
// the two maps share their keys.
const placeholders = import.meta.glob<string>(
  "/src/assets/**/*.{webp,png,jpg,jpeg,avif,gif}",
  { eager: true, query: "?lqip", import: "default" },
);

const byBasename = new Map<string, ImageMetadata>();
// Keyed by the image's emitted URL rather than its object, since a component
// that imports an image itself holds its own reference to the same asset.
const lqipBySrc = new Map<string, string>();
for (const [path, mod] of Object.entries(assets)) {
  const basename = path.split("/").pop();
  if (basename) byBasename.set(basename, mod.default);
  const lqip = placeholders[path];
  if (lqip) lqipBySrc.set(mod.default.src, lqip);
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

/**
 * The tiny blurred base64 placeholder (LQIP) for a local image, painted as a
 * blurred preview before the sharp image decodes. Undefined for an image
 * outside src/assets (e.g. a remote URL). Already encoded into the bundle, so
 * it is safe on on-demand pages as well as prerendered ones.
 */
export function getLqip(image: ImageMetadata | undefined): string | undefined {
  return image ? lqipBySrc.get(image.src) : undefined;
}
