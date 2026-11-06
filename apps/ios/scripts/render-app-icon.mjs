// Draw the app icons, HorizonCalendar's AppIcon.png and the watch app's
// (apps/watch), from their one source, apps/ios/AppIcon.svg. watchOS crops
// its icon to a circle, which the mark sits well inside. Run it after
// changing the SVG and commit all three:
//
//   node apps/ios/scripts/render-app-icon.mjs
//
// The app isn't a Node package, so this borrows the site's sharp (`pnpm
// install` at the root provides it) rather than adding one of its own.
import { createRequire } from "module";
import path from "path";
import { fileURLToPath } from "url";

const IOS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = path.join(IOS, "AppIcon.svg");
const TARGETS = [
  path.join(
    IOS,
    "HorizonCalendar/Assets.xcassets/AppIcon.appiconset/AppIcon.png",
  ),
  path.join(
    IOS,
    "../watch/HorizonTimeWatch/Assets.xcassets/AppIcon.appiconset/AppIcon.png",
  ),
];

const sharp = createRequire(path.join(IOS, "../web/package.json"))("sharp");

// 1024 square, the one size each asset catalog lists. App Store Connect
// rejects an icon with an alpha channel, so it's dropped, not just opaque.
for (const target of TARGETS) {
  await sharp(SOURCE)
    .resize(1024, 1024)
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toFile(target);
  console.log(`Wrote ${path.relative(process.cwd(), target)}`);
}
