import sharp from "sharp";

const QUERY = "?lqip";

// Importing an image with `?lqip` yields its blurred placeholder (a tiny WebP
// data URI) instead of the image itself. The placeholder is encoded here, while
// the bundle is built, so it ships as a string inside the bundle. Encoding it
// at render time instead reads the source image off disk, which a prerendered
// page can do but an on-demand one can't: the function has no `src/assets` to
// read, so the page would fail on the first request in production while
// working everywhere locally.
export default function lqip() {
  return {
    name: "lqip",
    // Ahead of Vite's own asset handling, which would otherwise claim the
    // image and hand back its URL.
    enforce: "pre",
    async load(id) {
      if (!id.endsWith(QUERY)) return null;
      const file = id.slice(0, -QUERY.length);
      this.addWatchFile(file);
      const buffer = await sharp(file)
        .resize(24, 24, { fit: "inside" })
        .webp({ quality: 40 })
        .toBuffer();
      const uri = `data:image/webp;base64,${buffer.toString("base64")}`;
      return `export default ${JSON.stringify(uri)};`;
    },
  };
}
