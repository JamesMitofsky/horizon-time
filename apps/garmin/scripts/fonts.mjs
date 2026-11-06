/**
 * Writes the face's fonts: Nunito, rounded, the sibling of the site's Mulish
 * by the same designer, as Connect IQ's bitmap fonts, each holding only the
 * characters it draws, in one set for each screen the face is made for
 * (scripts/devices.mjs), into that screen's resources-round-<w>x<h>/fonts/.
 * The compiler takes a watch's from the folder named for its screen, so each
 * watch carries only its own. Run it again whenever the sizes or weights
 * below, a screen, or the face's strings change, and commit what it writes.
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
import { DEVICES, REFERENCE_WIDTH, WIDTHS, resourcesFor } from "./devices.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const require = createRequire(import.meta.url);
const sharp = createRequire(here("../../web/package.json"))("sharp");

const GARMIN_DIR = here("../");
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
 * Each font: its resource id, Nunito's weight, its size in pixels to the em
 * on the Forerunner 965's screen, 454 across, and what it draws. On any
 * other screen each is that size scaled by the screen's width, so the face
 * keeps the 965's proportions, as the rest of its layout does. The reading's
 * was chosen on the 965 so that its widest line, `00:00 PS`, fits inside
 * the ring where the face lays it out with at least 16 pixels to spare, 8
 * at either end; the initials and the clock's time are about Garmin's
 * medium and small. Rounding a scaled size can eat into that, so
 * fitFace below works the layout out again on each screen and fails the
 * run if its reading, awake or asleep, or anything else written across
 * the middle, keeps less than that 16 scaled.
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

/**
 * A font's glyphs at its size, each with its advance and its ink in whole
 * pixels, and the font's ascent and descent: its line, from the top of its
 * tallest glyph to the bottom of its deepest.
 */
function measure({ id, weight, size, text }) {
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
  return { glyphs, ascent, descent };
}

/** How wide `text` is in a font `measure` measured: its glyphs' advances,
    as getTextWidthInPixels adds them. */
function widthOf({ glyphs }, text) {
  return [...text].reduce(
    (sum, char) => sum + glyphs.find((g) => g.char === char).advance,
    0,
  );
}

async function writeFont(dir, spec) {
  const { id, weight, size } = spec;
  const { glyphs, ascent, descent } = measure(spec);
  const inked = glyphs.filter((g) => g.inked);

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
    .toFile(dir + png);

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
  writeFileSync(dir + `${id}.fnt`, lines.join("\n") + "\n");

  console.log(
    `  ${id}: Nunito ${weight} at ${size}px, ${glyphs.length} glyphs, ${ascent + descent}px tall, page ${pageWidth}×${pageHeight}`,
  );
}

/** Each font, sized for a screen `width` across. */
const fontsFor = (width) =>
  FONTS.map((f) => ({
    ...f,
    size: Math.round((f.size * width) / REFERENCE_WIDTH),
  }));

// The face's layout, as source/HorizonTimeView.mc, PhaseRing.mc and
// ReadingLine.mc work it out from the screen and the fonts. Keep these in
// step with them.

/** The space between the reading and the clock's time (HorizonTimeView.GAP,
    scaled as onLayout scales it). */
const gapFor = (width) => Math.floor((8 * width) / REFERENCE_WIDTH);
/** How far in from the screen's edge the ring reaches (PhaseRing.layout). */
const ringFor = (width) => Math.max(4, Math.floor(width / 40));

/** A font's line height, from the top of its tallest glyph to the bottom
    of its deepest. */
const heightOf = (font) => font.ascent + font.descent;

/**
 * Where the face's two lines sit on a screen `width` across, from the
 * reading's line drawn in `digits` and `label` over the clock's time in
 * `time`, all `measure`d: the band the reading's line fills (its two fonts'
 * baselines meeting, ReadingLine.place), centred down the screen with the
 * clock's time and its gap beneath it (HorizonTimeView.onLayout), and the
 * clock's time's own band below that. Each is its top and its height.
 */
function layoutFor(width, digits, label, time) {
  const shift = digits.ascent - label.ascent;
  const height = Math.max(
    (shift < 0 ? -shift : 0) + heightOf(digits),
    (shift > 0 ? shift : 0) + heightOf(label),
  );
  const gap = gapFor(width);
  const middle = Math.floor((width - (gap + heightOf(time))) / 2);
  const top = middle - Math.floor(height / 2);
  const timeY = top + height + gap + Math.floor(heightOf(time) / 2);
  return {
    reading: { top, height },
    time: {
      top: timeY - Math.floor(heightOf(time) / 2),
      height: heightOf(time),
    },
  };
}

/** How wide a line across a screen `width` across can be inside the ring
    through the whole of a band: as wide as the ring is across at the
    band's row farthest from the screen's middle. */
function insideAt(width, { top, height }) {
  const centre = width / 2;
  const far = Math.max(Math.abs(top - centre), Math.abs(top + height - centre));
  const inside = centre - ringFor(width);
  return 2 * Math.sqrt(inside * inside - far * far);
}

/** The least a line may leave to spare on a screen `width` across: 16
    pixels on the 965's, 8 at either end, scaled. */
const leastSpare = (width) => (16 * width) / REFERENCE_WIDTH;

/**
 * Fails unless the reading fits inside the ring on a screen `width` across
 * with its fonts `fonts`, with leastSpare to spare, awake and asleep, and
 * the clock's time beneath it: what the fonts' sizes decide. The widest
 * reading is four of the widest digit about a colon, as the most a reading
 * reads is two places of hours and two of minutes, beside the widest
 * initials, and the widest clock's time the same in its font.
 *
 * Each message in a reading's place, and its hint in the clock's time's, is
 * checked the same way but only warned of, since what decides whether it
 * fits is its wording in resources/strings/strings.xml.
 */
function fitFace(width, fonts) {
  const font = Object.fromEntries(fonts.map((f) => [f.id, measure(f)]));
  const widest = (measured, texts) =>
    Math.max(...texts.map((t) => widthOf(measured, t)));
  const digitsWidth = (digits) =>
    4 * widest(digits, [..."0123456789"]) + widthOf(digits, ":");
  const readingWidth = (digits, label) =>
    digitsWidth(digits) +
    widthOf(label, " ") +
    widest(label, ["PR", "TS", "PS", "TR"]);
  const spareOf = ([, w, band]) => insideAt(width, band) - w;

  const lines = [];
  // Asleep, the initials are in the clock's time's font (HorizonTimeView's
  // _dimLine), and it's centred where the awake one is.
  for (const [when, digits, label] of [
    ["awake", font.ReadingDigits, font.ReadingLabel],
    ["asleep", font.DimDigits, font.Time],
  ]) {
    const { reading, time } = layoutFor(width, digits, label, font.Time);
    lines.push([`the reading ${when}`, readingWidth(digits, label), reading]);
    lines.push([`the clock's time ${when}`, digitsWidth(font.Time), time]);
  }
  for (const line of lines) {
    const spare = spareOf(line);
    if (spare < leastSpare(width)) {
      throw new Error(
        `On a ${width}-pixel screen, ${line[0]} leaves ${spare.toFixed(1)} pixels inside the ring; it needs ${leastSpare(width).toFixed(1)}. Make its font smaller.`,
      );
    }
  }
  console.log(
    `  The reading and the clock's time fit inside the ring, with at least ${Math.min(...lines.map(spareOf)).toFixed(1)} pixels to spare.`,
  );

  const { reading, time } = layoutFor(
    width,
    font.ReadingDigits,
    font.ReadingLabel,
    font.Time,
  );
  for (const [id, measured, band] of [
    ["NoPlace", font.ReadingLabel, reading],
    ["NoPlaceHint", font.Time, time],
    ["NoCrossing", font.ReadingLabel, reading],
    ["NoCrossingHint", font.Time, time],
  ]) {
    const spare = spareOf([id, widthOf(measured, strings[id]), band]);
    if (spare < leastSpare(width)) {
      console.warn(
        spare < 0
          ? `  Warning: "${strings[id]}" (${id}) runs ${(-spare).toFixed(0)} pixels past the inside of the ring; shorten it.`
          : `  Warning: "${strings[id]}" (${id}) leaves ${spare.toFixed(0)} pixels inside the ring, under the ${leastSpare(width).toFixed(0)} it needs; shorten it.`,
      );
    }
  }
}

for (const width of WIDTHS) {
  const folder = resourcesFor(width);
  const dir = `${GARMIN_DIR}${folder}/fonts/`;
  const watches = DEVICES.filter((d) => d.width === width).map((d) => d.name);
  console.log(`${folder}, for the ${watches.join(", ")}:`);
  const fonts = fontsFor(width);
  fitFace(width, fonts);
  mkdirSync(dir, { recursive: true });
  for (const font of fonts) {
    await writeFont(dir, font);
  }
  writeFileSync(
    dir + "fonts.xml",
    [
      "<!-- Written by scripts/fonts.mjs (pnpm garmin-fonts): don't edit by hand. -->",
      "<fonts>",
      ...fonts.map(
        (f) =>
          `    <font id="${f.id}" filename="${f.id}.fnt" antialias="true"/>`,
      ),
      "</fonts>",
      "",
    ].join("\n"),
  );
}
