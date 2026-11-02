/**
 * Writes the face's fonts into resources/fonts/: Nunito, rounded, the
 * sibling of the site's Mulish by the same designer, as Connect IQ's bitmap
 * fonts, each at one size for the Forerunner 965 and holding only the
 * characters it draws. Run it again whenever the sizes or weights below, or
 * the face's strings, change, and commit what it writes.
 *
 *   pnpm garmin-fonts
 *
 * Connect IQ reads a custom font as BMFont: a text file of each glyph's
 * place and metrics, and a PNG of the glyphs (resources/fonts/fonts.xml
 * names them, anti-aliased). Each glyph is drawn from Nunito's outline at
 * the font's size with sharp, white on transparent, its edges in the alpha
 * channel and, the same, in the grey of its colour channels, so the
 * compiler reads it either way. The watch colours it with setColor.
 *
 * A font's line is its glyphs' ink: from the top of the tallest to the
 * bottom of the deepest, with the baseline between. So the face, laying out
 * by a font's height and ascent, lays out what it draws, where Garmin's own
 * fonts carry room above and below their digits.
 *
 * Nunito comes from @fontsource/nunito, as the site gets its fonts, and its
 * outlines are read with opentype.js; both are the workspace's dev
 * dependencies. It reads sharp from apps/web, as cloud-shapes.mjs does.
 */
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import opentype from "opentype.js";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const require = createRequire(import.meta.url);
const sharp = createRequire(here("../../web/package.json"))("sharp");

const OUT_DIR = here("../resources/fonts/");
const STRINGS = here("../resources/strings/strings.xml");

const DIGITS = "0123456789:";
/** The label's initials (ReadingLine.INITIALS). */
const INITIALS = "PRST";

/** The face's strings, by id. */
const strings = Object.fromEntries(
  [
    ...readFileSync(STRINGS, "utf8").matchAll(
      /<string id="(\w+)">([^<]*)<\/string>/g,
    ),
  ].map(([, id, text]) => [id, text]),
);

/**
 * Each font: its resource id, Nunito's weight, its size in pixels to the
 * em, and what it draws. The sizes are the Forerunner 965's: the reading the
 * largest whose widest line, `00:00 PS`, fits inside the ring where the face
 * lays it out with 16 pixels to spare, 8 at either end (at 116, 8 more; at
 * 120, none), the initials and the clock's time at about Garmin's medium
 * and small.
 */
const FONTS = [
  {
    // The reading, awake.
    id: "ReadingDigits",
    weight: 600,
    size: 116,
    text: DIGITS,
  },
  {
    // The reading's initials beside it, awake, and a message in its place.
    id: "ReadingLabel",
    weight: 700,
    size: 50,
    text: INITIALS + " " + strings.NoPlace + strings.NoCrossing,
  },
  {
    // The clock's time, awake and asleep; the reading's initials asleep; a
    // message's hint.
    id: "Time",
    weight: 600,
    size: 42,
    text:
      DIGITS + INITIALS + " " + strings.NoPlaceHint + strings.NoCrossingHint,
  },
  {
    // The reading, asleep: smaller, and lighter, for fewer lit pixels.
    id: "DimDigits",
    weight: 500,
    size: 88,
    text: DIGITS,
  },
];

/** Space between glyphs in a font's PNG, in pixels. */
const SPACING = 1;
/** The widest a font's PNG grows before it starts a new row of glyphs. */
const PAGE_WIDTH = 1024;

const faces = new Map();
function face(weight) {
  if (!faces.has(weight)) {
    const file = require.resolve(
      `@fontsource/nunito/files/nunito-latin-${weight}-normal.woff`,
    );
    const bytes = readFileSync(file);
    faces.set(
      weight,
      opentype.parse(
        bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        ),
      ),
    );
  }
  return faces.get(weight);
}

/**
 * An opentype.js path as SVG path data, absolute, to `decimals` places.
 *
 * Not opentype.js's own toPathData: its rounding writes a coordinate whose
 * fraction is tiny, like 1e-17, as NaN, and librsvg stops drawing a path at
 * a NaN without a word, so a glyph would come out cut short wherever its
 * place on the page happened to land it on such a coordinate.
 */
function pathData(path, decimals = 3) {
  const n = (v) => +v.toFixed(decimals);
  const d = path.commands
    .map((c) =>
      c.type === "Z"
        ? "Z"
        : c.type === "Q"
          ? `Q${n(c.x1)} ${n(c.y1)} ${n(c.x)} ${n(c.y)}`
          : c.type === "C"
            ? `C${n(c.x1)} ${n(c.y1)} ${n(c.x2)} ${n(c.y2)} ${n(c.x)} ${n(c.y)}`
            : `${c.type}${n(c.x)} ${n(c.y)}`,
    )
    .join("");
  if (/NaN|Infinity/.test(d)) {
    throw new Error(`Path data isn't all numbers: ${d}`);
  }
  return d;
}

/** Each character of `text` once, in code point order. */
function charsOf(text) {
  return [...new Set([...text])].sort(
    (a, b) => a.codePointAt(0) - b.codePointAt(0),
  );
}

async function writeFont({ id, weight, size, text }) {
  const font = face(weight);
  const scale = size / font.unitsPerEm;

  // Each glyph's ink, in whole pixels around its origin on the baseline,
  // y up: rounded outward, so its anti-aliased edge stays inside.
  const glyphs = charsOf(text).map((char) => {
    const glyph = font.charToGlyph(char);
    if (glyph.index === 0) {
      throw new Error(
        `Nunito has no glyph for ${JSON.stringify(char)} (${id})`,
      );
    }
    const box = glyph.getBoundingBox();
    const inked = glyph.path.commands.length > 0;
    return {
      char,
      glyph,
      advance: Math.round(glyph.advanceWidth * scale),
      left: inked ? Math.floor(box.x1 * scale) : 0,
      right: inked ? Math.ceil(box.x2 * scale) : 0,
      top: inked ? Math.ceil(box.y2 * scale) : 0,
      bottom: inked ? Math.floor(box.y1 * scale) : 0,
      inked,
    };
  });
  const inked = glyphs.filter((g) => g.inked);
  const ascent = Math.max(...inked.map((g) => g.top));
  const descent = Math.max(0, ...inked.map((g) => -g.bottom));

  // Rows of glyphs, left to right, onto one page.
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  let pageWidth = 0;
  for (const g of glyphs) {
    g.width = g.right - g.left;
    g.height = g.top - g.bottom;
    if (x > 0 && x + g.width > PAGE_WIDTH) {
      x = 0;
      y += rowHeight + SPACING;
      rowHeight = 0;
    }
    g.x = x;
    g.y = y;
    x += g.width + SPACING;
    rowHeight = Math.max(rowHeight, g.height);
    pageWidth = Math.max(pageWidth, g.x + g.width);
  }
  const pageHeight = y + rowHeight;

  // Each glyph's outline at its place on the page: its origin `left` to
  // the left of its cell and its baseline `top` below the cell's top, both
  // whole pixels, so no glyph is drawn between them.
  const paths = inked
    .map(
      (g) =>
        `<path d="${pathData(g.glyph.getPath(g.x - g.left, g.y + g.top, size))}"/>`,
    )
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${pageWidth}" height="${pageHeight}"><g fill="#fff">${paths}</g></svg>`;
  const { data, info } = await sharp(Buffer.from(svg))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  // White, and as see-through as it's uncovered: each channel the alpha.
  for (let i = 0; i < data.length; i += info.channels) {
    const alpha = data[i + 3];
    data[i] = alpha;
    data[i + 1] = alpha;
    data[i + 2] = alpha;
  }
  const png = `${id}.png`;
  await sharp(data, {
    raw: { width: info.width, height: info.height, channels: info.channels },
  })
    .png()
    .toFile(OUT_DIR + png);

  const lines = [
    `info face="Nunito" size=${size} bold=${weight >= 600 ? 1 : 0} italic=0 charset="" unicode=1 stretchH=100 smooth=1 aa=1 padding=0,0,0,0 spacing=${SPACING},${SPACING} outline=0`,
    `common lineHeight=${ascent + descent} base=${ascent} scaleW=${pageWidth} scaleH=${pageHeight} pages=1 packed=0 alphaChnl=0 redChnl=0 greenChnl=0 blueChnl=0`,
    `page id=0 file="${png}"`,
    `chars count=${glyphs.length}`,
    ...glyphs.map(
      (g) =>
        `char id=${g.char.codePointAt(0)} x=${g.x} y=${g.y} width=${g.width} height=${g.height} xoffset=${g.left} yoffset=${ascent - g.top} xadvance=${g.advance} page=0 chnl=15`,
    ),
  ];
  writeFileSync(OUT_DIR + `${id}.fnt`, lines.join("\n") + "\n");

  console.log(
    `${id}: Nunito ${weight} at ${size}px, ${glyphs.length} glyphs, ${ascent + descent}px tall, page ${pageWidth}×${pageHeight}`,
  );
}

mkdirSync(OUT_DIR, { recursive: true });
for (const font of FONTS) {
  await writeFont(font);
}
writeFileSync(
  OUT_DIR + "fonts.xml",
  [
    "<!-- Written by scripts/fonts.mjs (pnpm garmin-fonts): don't edit by hand. -->",
    "<fonts>",
    ...FONTS.map(
      (f) => `    <font id="${f.id}" filename="${f.id}.fnt" antialias="true"/>`,
    ),
    "</fonts>",
    "",
  ].join("\n"),
);
