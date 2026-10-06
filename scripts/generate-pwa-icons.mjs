// Generate PWA icons from public/jm-logo.svg using sharp.
// Run once with: pnpm icons:pwa  (commit the resulting PNGs)
import sharp from "sharp";
import { fileURLToPath } from "url";
import path from "path";
import fs from "fs/promises";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const src = path.join(root, "public", "jm-logo.svg");
const outDir = path.join(root, "public", "icons");

const WHITE = { r: 255, g: 255, b: 255, alpha: 1 };

// Render the svg centered onto a square white canvas with the given inner
// scale (fraction of the canvas the logo occupies — leaves safe padding).
async function render(size, scale, outFile) {
  const inner = Math.round(size * scale);
  const logo = await sharp(src)
    .resize(inner, inner, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();

  await sharp({
    create: { width: size, height: size, channels: 4, background: WHITE },
  })
    .composite([{ input: logo, gravity: "center" }])
    .png()
    .toFile(path.join(outDir, outFile));

  console.log(`  wrote icons/${outFile} (${size}x${size})`);
}

async function main() {
  await fs.mkdir(outDir, { recursive: true });
  console.log("Generating PWA icons from public/jm-logo.svg ...");
  // Standard icons: minimal padding.
  await render(192, 0.84, "icon-192.png");
  await render(512, 0.84, "icon-512.png");
  // Maskable: ~20% safe-area padding so platform masks don't clip the logo.
  await render(512, 0.6, "icon-512-maskable.png");
  // Apple touch icon (iOS ignores manifest icons).
  await render(180, 0.84, "apple-touch-icon.png");
  console.log("Done.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
