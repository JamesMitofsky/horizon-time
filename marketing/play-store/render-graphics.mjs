// Render Google Play Store graphics for Horizon Time & Calendar:
//   - metadata/en-US/images/icon.png           (512x512 PNG, from apps/ios/AppIcon.svg)
//   - metadata/en-US/images/featureGraphic.png (1024x500 24-bit PNG, no alpha)
//
// Run from anywhere:
//   node marketing/play-store/render-graphics.mjs
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const OUT = path.join(HERE, "metadata/en-US/images");
const ICON_SRC = path.join(ROOT, "apps/ios/AppIcon.svg");

const webRequire = createRequire(path.join(ROOT, "apps/web/package.json"));
const sharp = webRequire("sharp");
const satori = webRequire("satori").default;

fs.mkdirSync(OUT, { recursive: true });

// 1. High-res store icon: 512x512 PNG, opaque white background, exact match to
// apps/ios/AppIcon.svg and res/drawable/ic_launcher_foreground.xml.
const iconOut = path.join(OUT, "icon.png");
await sharp(ICON_SRC)
  .resize(512, 512)
  .png({ compressionLevel: 9 })
  .toFile(iconOut);
console.log(`Wrote ${path.relative(ROOT, iconOut)} (512x512)`);

// 2. Feature graphic: 1024x500 24-bit PNG (no alpha).
// Uses Satori + Nunito (from root devDependencies) over Horizon Time's sunrise
// sky gradient and its three-band horizon mark.
const nunitoDir = path.join(ROOT, "node_modules/@fontsource/nunito/files");
const fontRegular = fs.readFileSync(
  path.join(nunitoDir, "nunito-latin-400-normal.woff"),
);
const fontSemiBold = fs.readFileSync(
  path.join(nunitoDir, "nunito-latin-600-normal.woff"),
);
const fontBold = fs.readFileSync(
  path.join(nunitoDir, "nunito-latin-700-normal.woff"),
);

// Render the app icon tile (white rounded-square with the three-band horizon
// circle centered inside, matching apps/ios/AppIcon.svg).
const markSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="240" height="240">
  <rect width="1024" height="1024" rx="224" fill="#ffffff" />
  <circle cx="512" cy="512" r="320" fill="#e59b94" />
  <path d="M210.301 405.333A320 320 0 0 1 813.699 405.333Z" fill="#fad18a" />
  <path d="M813.699 618.667A320 320 0 0 1 210.301 618.667Z" fill="#6778aa" />
</svg>`;
const markDataUri = `data:image/svg+xml;base64,${Buffer.from(markSvg).toString("base64")}`;

const element = {
  type: "div",
  props: {
    style: {
      width: "1024px",
      height: "500px",
      display: "flex",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      padding: "0 76px",
      background:
        "linear-gradient(180deg, #1b2442 0%, #3d4f7c 26%, #6778aa 48%, #c98c8f 70%, #e59b94 84%, #fad18a 100%)",
      fontFamily: "Nunito",
      position: "relative",
    },
    children: [
      // Left: Brand mark + title + calm tagline
      {
        type: "div",
        props: {
          style: {
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            maxWidth: "540px",
          },
          children: [
            {
              type: "div",
              props: {
                style: {
                  display: "flex",
                  alignItems: "center",
                  marginBottom: "22px",
                  borderRadius: "20px",
                  boxShadow: "0 14px 34px rgba(15, 20, 40, 0.28)",
                },
                children: [
                  {
                    type: "img",
                    props: {
                      src: markDataUri,
                      width: 84,
                      height: 84,
                      style: {
                        borderRadius: "20px",
                      },
                    },
                  },
                ],
              },
            },
            {
              type: "div",
              props: {
                style: {
                  fontSize: "52px",
                  fontWeight: 700,
                  color: "#ffffff",
                  lineHeight: 1.08,
                  letterSpacing: "-0.02em",
                  textShadow: "0 2px 16px rgba(15, 20, 40, 0.25)",
                },
                children: "Horizon Time & Calendar",
              },
            },
            {
              type: "div",
              props: {
                style: {
                  marginTop: "16px",
                  fontSize: "24px",
                  fontWeight: 400,
                  color: "rgba(255, 255, 255, 0.92)",
                  lineHeight: 1.35,
                },
                children:
                  "Your calendar, measured from sunrise and sunset where you are.",
              },
            },
          ],
        },
      },
      // Right: Faithful Horizon Time widget preview (reading + flipside over sky glow, no clock time)
      {
        type: "div",
        props: {
          style: {
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            alignItems: "center",
            width: "300px",
            height: "240px",
            borderRadius: "36px",
            padding: "28px 30px",
            background:
              "radial-gradient(circle at 82% 88%, rgba(250, 209, 138, 0.92) 0%, rgba(229, 155, 148, 0.78) 38%, rgba(103, 120, 170, 0.85) 72%, rgba(35, 48, 86, 0.96) 100%)",
            border: "1.5px solid rgba(255, 255, 255, 0.34)",
            boxShadow: "0 24px 56px rgba(15, 20, 40, 0.34)",
            textAlign: "center",
          },
          children: [
            {
              type: "div",
              props: {
                style: {
                  display: "flex",
                  alignItems: "baseline",
                  gap: "10px",
                },
                children: [
                  {
                    type: "span",
                    props: {
                      style: {
                        fontSize: "62px",
                        fontWeight: 700,
                        color: "#ffffff",
                        lineHeight: 1.0,
                        letterSpacing: "-0.03em",
                        textShadow: "0 2px 14px rgba(15, 20, 40, 0.24)",
                      },
                      children: "3:18",
                    },
                  },
                  {
                    type: "span",
                    props: {
                      style: {
                        fontSize: "26px",
                        fontWeight: 600,
                        color: "rgba(255, 255, 255, 0.92)",
                      },
                      children: "pastrise",
                    },
                  },
                ],
              },
            },
            {
              type: "div",
              props: {
                style: {
                  marginTop: "14px",
                  fontSize: "20px",
                  fontWeight: 600,
                  color: "rgba(255, 255, 255, 0.8)",
                  letterSpacing: "0.01em",
                },
                children: "10:52 tilset",
              },
            },
          ],
        },
      },
    ],
  },
};

const svg = await satori(element, {
  width: 1024,
  height: 500,
  fonts: [
    { name: "Nunito", data: fontRegular, weight: 400, style: "normal" },
    { name: "Nunito", data: fontSemiBold, weight: 600, style: "normal" },
    { name: "Nunito", data: fontBold, weight: 700, style: "normal" },
  ],
});

const featureOut = path.join(OUT, "featureGraphic.png");
await sharp(Buffer.from(svg))
  .resize(1024, 500)
  .removeAlpha()
  .png({ compressionLevel: 9 })
  .toFile(featureOut);
console.log(`Wrote ${path.relative(ROOT, featureOut)} (1024x500)`);
