/**
 * The Connect IQ Store's images for the watch face, written into
 * build/store/ (gitignored: the repository keeps no PNG or JPEG of its own,
 * scripts/check-webp-images.mjs, and these are made again from source):
 *
 *   hero/    1440×720, at most 2048 KB: the Store's banner
 *   cover/   500×500: the listing's tile
 *   screen/  under 150 KB each: the detail page's images, three sets: the
 *            bare screen as the watch shows it (454×454), the watch on its
 *            sky, and the watch with a line on what it shows
 *
 *   pnpm garmin-store
 *
 * With STORE_SVG=1 it also keeps each image's SVG, in build/store/svg/, to
 * see what a render was given.
 *
 * Every watch screen in them is face.ts's: a frame the watch itself would
 * show at that moment and place, so the Store never promises what the face
 * doesn't draw. Around it, the backdrops are the site's sky for the same
 * moment, with its watercolour clouds and its stars, and the watch is our
 * own drawing, not Garmin's device art.
 *
 * Each image is rendered from SVG by sharp, which the site already depends
 * on, and saved as PNG when that fits its budget, else as the best JPEG that
 * does.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import {
  horizonFlipside,
  horizonTime,
  sunCrossings,
  type HorizonCoordinates,
} from "../../../packages/horizon-time/src/horizon-time.ts";
import {
  SPARKLE_PATH,
  STARS,
  skyAt,
  starCount,
} from "../../web/src/lib/sky.ts";
import {
  SCREEN,
  cloudsAt,
  drawFace,
  nunito,
  pathData,
  type Face,
} from "./face.ts";
import { intoPhoto, type Grade, type Screen } from "./photo.ts";
import { photoPsd } from "./psd.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const sharp = createRequire(here("../../web/package.json"))("sharp");
const OUT = here("../build/store/");

/* ── The moments ────────────────────────────────────────────────────────── */

/** Where the images are set: the face doesn't show its place, only the sky
    and the clock there. Boulder, near the equinox, when day and night run
    about as long, so the ring's halves read as halves. */
const PLACE: HorizonCoordinates = { latitude: 40.015, longitude: -105.27 };
const ZONE = "America/Denver";
const { sunrise, sunset } = sunCrossings(
  new Date("2026-09-20T18:00:00Z"),
  PLACE.latitude,
  PLACE.longitude,
);
const MINUTE = 60_000;
const after = (crossing: Date | null, minutes: number) =>
  new Date(crossing!.getTime() + minutes * MINUTE);

/** Each moment the images show, and whether its clouds should be on show
    (by day) or out of the stars' way (by night). */
const MOMENTS = {
  dawn: { at: after(sunrise, -25), clouds: "show" },
  sunrise: { at: after(sunrise, 6), clouds: "show" },
  morning: { at: after(sunrise, 150), clouds: "show" },
  afternoon: { at: after(sunset, -135), clouds: "show" },
  sunset: { at: after(sunset, -9), clouds: "show" },
  dusk: { at: after(sunset, 38), clouds: "show" },
  night: { at: after(sunrise, -120), clouds: "hide" },
} as const;
type Moment = keyof typeof MOMENTS;

/** The frame within a minute and a half of a moment whose clouds sit best: the
    face drifts them by the clock's seconds, so any of these is a frame it
    shows. By day, as many as can be seen without crossing the reading; by
    night, as few as can be, so the stars show. */
function bestSecond(at: Date, want: "show" | "hide") {
  const reading = { left: 60, right: 394, top: 150, bottom: 300 };
  let best = at;
  let bestScore = -Infinity;
  for (let s = -90; s <= 90; s++) {
    const time = new Date(at.getTime() + s * 1000);
    let seen = 0;
    let crossing = 0;
    for (const cloud of cloudsAt(Math.floor(time.getTime() / 1000))) {
      const ys = cloud.outline.map(([, y]) => y);
      const top = Math.min(...ys);
      const bottom = Math.max(...ys);
      const middle = (top + bottom) / 2;
      // The screen's width at the cloud's height, a little inside the ring.
      const chord = Math.sqrt(Math.max(0, 205 ** 2 - (middle - 227) ** 2));
      const left = Math.max(cloud.left, 227 - chord);
      const right = Math.min(cloud.left + cloud.width, 227 + chord);
      const inView = Math.max(0, right - left) / cloud.width;
      const area = cloud.width * (bottom - top);
      seen += (inView > 0.95 ? 1 : inView * 0.5) * Math.sqrt(area);
      const overlapX = Math.max(
        0,
        Math.min(cloud.left + cloud.width, reading.right) -
          Math.max(cloud.left, reading.left),
      );
      const overlapY = Math.max(
        0,
        Math.min(bottom, reading.bottom) - Math.max(top, reading.top),
      );
      crossing += Math.sqrt(overlapX * overlapY);
    }
    const score = want === "show" ? seen - 1.2 * crossing : -seen;
    if (score > bestScore) {
      bestScore = score;
      best = time;
    }
  }
  return best;
}

const TIMES = Object.fromEntries(
  Object.entries(MOMENTS).map(([name, { at, clouds }]) => [
    name,
    bestSecond(at, clouds),
  ]),
) as Record<Moment, Date>;

const face = (moment: Moment, asleep = false) =>
  drawFace({ at: TIMES[moment], place: PLACE, zone: ZONE, asleep });

/* ── Type ───────────────────────────────────────────────────────────────── */

interface TextOptions {
  size: number;
  weight?: number;
  anchor?: "start" | "middle" | "end";
  fill: string;
  opacity?: number;
}

/** `text` as Nunito outlines, its baseline at `y`. */
function text(
  str: string,
  x: number,
  y: number,
  { size, weight = 700, anchor = "start", fill, opacity = 1 }: TextOptions,
) {
  // Glyph by glyph, with the font's kerning: opentype.js's own shaping
  // can't read Nunito's substitution tables, and plain Latin needs none.
  const font = nunito(weight);
  const scale = size / font.unitsPerEm;
  const glyphs = [...str].map((char) => font.charToGlyph(char));
  const offsets: number[] = [];
  let width = 0;
  glyphs.forEach((glyph, i) => {
    if (i > 0) width += font.getKerningValue(glyphs[i - 1], glyph) * scale;
    offsets.push(width);
    width += glyph.advanceWidth! * scale;
  });
  const left =
    anchor === "middle" ? x - width / 2 : anchor === "end" ? x - width : x;
  const d = glyphs
    .map((glyph, i) => pathData(glyph.getPath(left + offsets[i], y, size)))
    .join("");
  return `<path d="${d}" fill="${fill}"${opacity < 1 ? ` fill-opacity="${opacity}"` : ""}/>`;
}

/** Horizon Time's mark (apps/web/public/favicon.svg), `size` across,
    centred on (x, y). */
function mark(x: number, y: number, size: number) {
  const s = size / 30;
  return `<g transform="translate(${x - 16 * s} ${y - 16 * s}) scale(${s})"><circle cx="16" cy="16" r="15" fill="#e59b94"/><path d="M1.858 11A15 15 0 0 1 30.142 11Z" fill="#fad18a"/><path d="M30.142 21A15 15 0 0 1 1.858 21Z" fill="#6778aa"/></g>`;
}

/* ── The sky around the watch ───────────────────────────────────────────── */

const toDataUri = async (file: string, width: number) =>
  `data:image/png;base64,${(
    await sharp(file).resize({ width }).png().toBuffer()
  ).toString("base64")}`;
const SKY_ASSETS = here("../../web/src/assets/sky/");
const CLOUD_IMAGES = {
  "cloud-1": await toDataUri(SKY_ASSETS + "cloud-1.webp", 900),
  "cloud-3": await toDataUri(SKY_ASSETS + "cloud-3.webp", 900),
};
const CLOUD_ASPECT = 1045 / 1400;
const PAPER = await toDataUri(SKY_ASSETS + "paper-noise.webp", 128);

/** A watercolour cloud on a backdrop: its image, its left edge and top,
    its width, and its opacity in full daylight. */
interface BackdropCloud {
  image: "cloud-1" | "cloud-3";
  x: number;
  y: number;
  w: number;
  opacity: number;
}

let ids = 0;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The site's sky at `at` over the box (x, y, w, h), as its page paints it:
 * the glow round the sun's place, the paper's grain, the stars as many as
 * the box holds at `starScale` times their size, and `clouds`, faded as
 * the sky fades them.
 */
function sky(
  at: Date,
  box: { x: number; y: number; w: number; h: number },
  {
    clouds = [] as BackdropCloud[],
    starScale = 1,
    starDensity = 1,
    clear = [] as Box[],
  } = {},
) {
  const id = `sky${ids++}`;
  const s = skyAt(at, PLACE);
  const { x, y, reach } = s.glowCentre;
  const parts = [
    `<radialGradient id="${id}" cx="${x}" cy="${y}" r="${reach}">${s.glow
      .map(
        (stop, i) =>
          `<stop offset="${(i / (s.glow.length - 1)).toFixed(4)}" stop-color="${stop}"/>`,
      )
      .join("")}</radialGradient>`,
    `<pattern id="${id}-paper" width="128" height="128" patternUnits="userSpaceOnUse"><image href="${PAPER}" width="128" height="128"/></pattern>`,
    `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" fill="url(#${id})"/>`,
    `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" fill="url(#${id}-paper)"/>`,
  ];
  if (s.stars > 0) {
    const count = Math.min(
      STARS.length,
      Math.round(starCount(box.w, box.h) * starDensity),
    );
    for (const star of STARS.slice(0, count)) {
      const cx = box.x + (star.left / 100) * box.w;
      const cy = box.y + (star.top / 100) * box.h;
      if (
        clear.some(
          (c) => cx >= c.x && cx <= c.x + c.w && cy >= c.y && cy <= c.y + c.h,
        )
      ) {
        continue;
      }
      const opacity = +(star.brightness * s.stars).toFixed(3);
      const size = star.size * starScale;
      if (star.sparkle) {
        parts.push(
          `<circle cx="${cx}" cy="${cy}" r="${size * 0.22}" fill="${star.tint}" fill-opacity="${opacity * 0.3}"/>`,
          `<path d="${SPARKLE_PATH}" transform="translate(${cx} ${cy}) scale(${size / 2})" fill="${star.tint}" fill-opacity="${opacity}"/>`,
        );
      } else {
        parts.push(
          `<circle cx="${cx}" cy="${cy}" r="${size * 1.4}" fill="${star.tint}" fill-opacity="${opacity * 0.12}"/>`,
          `<circle cx="${cx}" cy="${cy}" r="${size / 2}" fill="${star.tint}" fill-opacity="${opacity}"/>`,
        );
      }
    }
  }
  for (const cloud of clouds) {
    parts.push(
      `<image href="${CLOUD_IMAGES[cloud.image]}" x="${box.x + cloud.x}" y="${box.y + cloud.y}" width="${cloud.w}" height="${cloud.w * CLOUD_ASPECT}" opacity="${+(cloud.opacity * s.clouds).toFixed(3)}"/>`,
    );
  }
  return { svg: parts.join(""), sky: s };
}

/**
 * Several skies side by side across a box, each over its own stretch of
 * it, fading into the next over `fade` pixels: a day turning to night.
 */
function skies(
  stretches: { at: Date; from: number; to: number; clouds?: BackdropCloud[] }[],
  h: number,
  fade: number,
  options: { starScale?: number; starDensity?: number; clear?: Box[] } = {},
) {
  const total = stretches.at(-1)!.to;
  return stretches
    .map(({ at, from, to, clouds }, i) => {
      const id = `fade${ids++}`;
      const x = Math.max(0, from - fade);
      const w = Math.min(total, to + fade) - x;
      const inner = sky(at, { x, y: 0, w, h }, { clouds, ...options }).svg;
      if (i === 0) return inner;
      return (
        `<linearGradient id="${id}-g" gradientUnits="userSpaceOnUse" x1="${from - fade}" x2="${from + fade}" y1="0" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff"/></linearGradient>` +
        `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${total}" height="${h}"><rect x="${x}" y="0" width="${w}" height="${h}" fill="url(#${id}-g)"/></mask>` +
        `<g mask="url(#${id})">${inner}</g>`
      );
    })
    .join("");
}

/* ── The watch ──────────────────────────────────────────────────────────── */

/** A strap's colours: its edge, its body and its crown. */
interface Strap {
  edge: string;
  body: string;
  crown: string;
}

const STRAPS = {
  midnight: { edge: "#141827", body: "#222a43", crown: "#323c5c" },
  sand: { edge: "#9c8569", body: "#c6b294", crown: "#ddcdb2" },
  rose: { edge: "#8f5450", body: "#bb7f78", crown: "#d49d95" },
  slate: { edge: "#24282f", body: "#3a3f48", crown: "#4f5560" },
} satisfies Record<string, Strap>;

/** The case's metal. */
const FINISHES = {
  titanium: ["#e3e5e8", "#9ea3aa", "#585c63", "#2f3237", "#a9aeb5"],
  graphite: ["#8b9098", "#50545b", "#2b2e33", "#17191c", "#61666e"],
} as const;

/**
 * A round sports watch of our own drawing around `face`, centred on the
 * origin, in the screen's pixels: a graphite case with lugs, a metal bezel,
 * five buttons, the glass over the screen, and a strap running off top and
 * bottom, or none.
 */
function watch(
  face: Face,
  {
    strap = null as Strap | null,
    finish = "titanium" as keyof typeof FINISHES,
    shadow = 0.45,
  } = {},
) {
  const id = `watch${ids++}`;
  const metal = FINISHES[finish];
  const parts: string[] = [];
  parts.push(
    `<filter id="${id}-blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="28"/></filter>`,
    `<linearGradient id="${id}-case" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#40444c"/><stop offset="0.45" stop-color="#1f2125"/><stop offset="1" stop-color="#0c0d0f"/></linearGradient>`,
    `<linearGradient id="${id}-metal" x1="0.1" y1="0" x2="0.9" y2="1">${metal
      .map(
        (color, i) =>
          `<stop offset="${i / (metal.length - 1)}" stop-color="${color}"/>`,
      )
      .join("")}</linearGradient>`,
    `<linearGradient id="${id}-button" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${metal[1]}"/><stop offset="1" stop-color="${metal[3]}"/></linearGradient>`,
    `<linearGradient id="${id}-glass" x1="0.15" y1="0" x2="0.65" y2="0.75"><stop offset="0" stop-color="#fff" stop-opacity="0.16"/><stop offset="0.45" stop-color="#fff" stop-opacity="0.03"/><stop offset="0.46" stop-color="#fff" stop-opacity="0"/></linearGradient>`,
  );

  if (shadow > 0) {
    parts.push(
      `<ellipse cx="0" cy="34" rx="${strap ? 200 : 300}" ry="${strap ? 700 : 330}" fill="#000" opacity="${shadow}" filter="url(#${id}-blur)"/>`,
    );
  }

  if (strap) {
    parts.push(
      `<linearGradient id="${id}-strap" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${strap.edge}"/><stop offset="0.1" stop-color="${strap.body}"/><stop offset="0.5" stop-color="${strap.crown}"/><stop offset="0.9" stop-color="${strap.body}"/><stop offset="1" stop-color="${strap.edge}"/></linearGradient>`,
      `<linearGradient id="${id}-root" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.45"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>`,
      `<linearGradient id="${id}-root-up" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#000" stop-opacity="0.45"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>`,
    );
    for (const sign of [-1, 1]) {
      const y = (v: number) => sign * v;
      parts.push(
        `<path d="M-132 ${y(250)} L132 ${y(250)} L124 ${y(420)} L124 ${y(3000)} L-124 ${y(3000)} L-124 ${y(420)} Z" fill="url(#${id}-strap)"/>`,
        // Shade where it tucks under the case.
        `<rect x="-132" y="${sign < 0 ? -420 : 330}" width="264" height="90" fill="url(#${id}-${sign < 0 ? "root-up" : "root"})"/>`,
        // Two grooves along it.
        `<rect x="-92" y="${sign < 0 ? -3000 : 380}" width="3" height="2620" fill="#000" fill-opacity="0.13"/>`,
        `<rect x="89" y="${sign < 0 ? -3000 : 380}" width="3" height="2620" fill="#000" fill-opacity="0.13"/>`,
      );
    }
    // The keeper, and the holes for the buckle's pin.
    parts.push(
      `<rect x="-136" y="560" width="272" height="40" rx="12" fill="${strap.edge}"/>`,
      `<rect x="-136" y="560" width="272" height="10" rx="5" fill="#fff" fill-opacity="0.12"/>`,
      ...Array.from(
        { length: 9 },
        (_, i) =>
          `<ellipse cx="0" cy="${700 + i * 62}" rx="11" ry="13" fill="${strap.edge}"/><ellipse cx="0" cy="${697 + i * 62}" rx="9" ry="10" fill="#000" fill-opacity="0.35"/>`,
      ),
    );
  }

  // Buttons: three on the left, two on the right, tucked under the case.
  for (const angle of [60, 120, 240, 270, 300]) {
    parts.push(
      `<g transform="rotate(${angle})"><rect x="-30" y="-312" width="60" height="30" rx="9" fill="url(#${id}-button)"/><rect x="-30" y="-312" width="60" height="5" rx="2.5" fill="#fff" fill-opacity="0.25"/></g>`,
    );
  }

  parts.push(
    // Lugs, and the case.
    `<rect x="-158" y="-336" width="316" height="672" rx="64" fill="url(#${id}-case)"/>`,
    `<circle r="299" fill="url(#${id}-case)"/>`,
    `<circle r="298" fill="none" stroke="#fff" stroke-opacity="0.14" stroke-width="2"/>`,
    // The bezel.
    `<path d="M0 -287A287 287 0 1 1 0 287A287 287 0 1 1 0 -287ZM0 -246A246 246 0 1 0 0 246A246 246 0 1 0 0 -246Z" fill="url(#${id}-metal)" fill-rule="evenodd"/>`,
    `<circle r="286" fill="none" stroke="#fff" stroke-opacity="0.3" stroke-width="1.5"/>`,
    `<circle r="266" fill="none" stroke="#000" stroke-opacity="0.12" stroke-width="1.5"/>`,
    `<circle r="247" fill="none" stroke="#000" stroke-opacity="0.6" stroke-width="3"/>`,
    // The black around the screen, the screen, and the glass over both.
    `<circle r="246" fill="#030405"/>`,
    `<g transform="translate(${-SCREEN / 2} ${-SCREEN / 2})">${face.svg}</g>`,
    `<circle r="246" fill="url(#${id}-glass)"/>`,
  );
  return `<g>${parts.join("")}</g>`;
}

/** The screen alone, with a thin black rim and a shadow, centred on the
    origin. */
function bareScreen(face: Face) {
  const id = `bare${ids++}`;
  return (
    `<g><filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="18"/></filter>` +
    `<circle cy="18" r="236" fill="#000" opacity="0.35" filter="url(#${id})"/>` +
    `<circle r="236" fill="#050608"/>` +
    `<g transform="translate(${-SCREEN / 2} ${-SCREEN / 2})">${face.svg}</g></g>`
  );
}

const place = (svg: string, x: number, y: number, scale: number) =>
  `<g transform="translate(${x} ${y}) scale(${scale})">${svg}</g>`;

/* ── Saving ─────────────────────────────────────────────────────────────── */

const written: { file: string; bytes: number; w: number; h: number }[] = [];

/** Renders `body` at w×h into `name`, over `under` (a w×h image) if
    given: PNG if it fits in `budget` bytes, else the highest-quality JPEG
    that does. */
async function save(
  name: string,
  w: number,
  h: number,
  body: string,
  budget: number,
  under?: Buffer,
) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
  if (process.env.STORE_SVG) {
    mkdirSync(OUT + "svg", { recursive: true });
    writeFileSync(OUT + "svg/" + name.replaceAll("/", "-") + ".svg", svg);
  }
  const raster = under
    ? await sharp(under)
        .composite([{ input: Buffer.from(svg) }])
        .png()
        .toBuffer()
    : await sharp(Buffer.from(svg)).flatten({ background: "#000" }).toBuffer();
  let file = `${name}.png`;
  let bytes = await sharp(raster).png({ compressionLevel: 9 }).toBuffer();
  if (bytes.length > budget) {
    file = `${name}.jpg`;
    for (let quality = 95; quality >= 50; quality -= 1) {
      bytes = await sharp(raster)
        .jpeg({ quality, mozjpeg: true, chromaSubsampling: "4:4:4" })
        .toBuffer();
      if (bytes.length <= budget) break;
    }
    if (bytes.length > budget) {
      throw new Error(`${name} won't fit in ${budget} bytes`);
    }
  }
  mkdirSync(OUT + name.split("/").slice(0, -1).join("/"), { recursive: true });
  writeFileSync(OUT + file, bytes);
  written.push({ file, bytes: bytes.length, w, h });
}

/** The Store's limits, with room for how it counts a kilobyte. */
const HERO_BUDGET = 2_000_000;
const SCREEN_BUDGET = 145_000;
const COVER_BUDGET = 1_000_000;

/* ── What each image says ───────────────────────────────────────────────── */

const LABEL_NAMES = {
  pastrise: "Past rise",
  tilset: "Til set",
  pastset: "Past set",
  tilrise: "Til rise",
} as const;

/** A reading in words: `2 hours 15 minutes until sunset`. */
function inWords(face: Face) {
  const { seconds, label } = face.reading;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const parts = [
    hours ? `${hours} hour${hours === 1 ? "" : "s"}` : "",
    minutes || !hours ? `${minutes} minute${minutes === 1 ? "" : "s"}` : "",
  ].filter(Boolean);
  const tail = {
    pastrise: "since sunrise",
    tilset: "until sunset",
    pastset: "since sunset",
    tilrise: "until sunrise",
  }[label];
  return `${parts.join(" ")} ${tail}`;
}

/** Text colours for a stretch of sky: ink and its quieter second. */
function inkFor(at: Date, focus: { x: number; y: number }) {
  return skyAt(at, PLACE, focus).scheme === "light"
    ? { ink: "#14131c", soft: "#14131c", softOpacity: 0.68 }
    : { ink: "#ffffff", soft: "#ffffff", softOpacity: 0.74 };
}

/* ── Hero: 1440×720 ─────────────────────────────────────────────────────── */

const HW = 1440;
const HH = 720;

/** A watch on a strap to one side, the name and a line to the other. */
async function heroSingle(
  name: string,
  moment: Moment,
  {
    side,
    strap,
    finish = "titanium" as keyof typeof FINISHES,
    headline,
    lines,
    clouds = [] as BackdropCloud[],
  }: {
    side: "left" | "right";
    strap: Strap;
    finish?: keyof typeof FINISHES;
    headline: string[];
    lines: string[];
    clouds?: BackdropCloud[];
  },
) {
  const at = TIMES[moment];
  const watchX = side === "right" ? 1050 : 390;
  const textX = side === "right" ? 120 : 760;
  const ink = inkFor(at, { x: (textX + 250) / HW, y: 0.5 });
  const top = 360 - (headline.length * 76 + lines.length * 36 + 120) / 2;
  const backdrop = sky(
    at,
    { x: 0, y: 0, w: HW, h: HH },
    {
      clouds,
      starScale: 1.5,
      starDensity: 1.6,
      clear: [{ x: textX - 30, y: top - 30, w: 620, h: 420 }],
    },
  );
  const body = [
    backdrop.svg,
    place(watch(face(moment), { strap, finish }), watchX, 360, 0.98),
    mark(textX + 22, top + 22, 44),
    text("Horizon Time", textX + 62, top + 37, {
      size: 30,
      weight: 800,
      fill: ink.ink,
    }),
    ...headline.map((line, i) =>
      text(line, textX, top + 130 + i * 76, {
        size: 66,
        weight: 800,
        fill: ink.ink,
      }),
    ),
    ...lines.map((line, i) =>
      text(line, textX, top + 130 + headline.length * 76 - 10 + i * 36, {
        size: 26,
        weight: 600,
        fill: ink.soft,
        opacity: ink.softOpacity,
      }),
    ),
    text(
      "Watch face for Forerunner 965",
      textX,
      top + 130 + headline.length * 76 + lines.length * 36 + 34,
      {
        size: 20,
        weight: 700,
        fill: ink.soft,
        opacity: ink.softOpacity * 0.85,
      },
    ),
  ];
  await save(`hero/${name}`, HW, HH, body.join(""), HERO_BUDGET);
}

async function heroes() {
  await heroSingle("1-sunrise", "sunrise", {
    side: "right",
    strap: STRAPS.midnight,
    headline: ["Time, counted", "from the sun."],
    lines: [
      "How long since or until the sun",
      "crosses the horizon where you are.",
    ],
    clouds: [
      { image: "cloud-3", x: -120, y: 470, w: 520, opacity: 0.6 },
      { image: "cloud-1", x: 520, y: 40, w: 300, opacity: 0.55 },
      { image: "cloud-1", x: 1250, y: 520, w: 260, opacity: 0.5 },
    ],
  });

  await heroSingle("2-sunset", "sunset", {
    side: "left",
    strap: STRAPS.rose,
    headline: ["Every minute", "until sunset."],
    lines: [
      "Sunrise and sunset, read at a glance:",
      "the ring fills as the day runs out.",
    ],
    clouds: [
      { image: "cloud-3", x: 1060, y: 40, w: 460, opacity: 0.55 },
      { image: "cloud-1", x: 740, y: 560, w: 260, opacity: 0.5 },
      { image: "cloud-1", x: -80, y: 30, w: 240, opacity: 0.45 },
    ],
  });

  await heroSingle("3-night", "night", {
    side: "left",
    strap: STRAPS.sand,
    finish: "graphite",
    headline: ["Counting down", "to sunrise."],
    lines: [
      "By night the stars come out on your wrist,",
      "and the ring fills white till dawn.",
    ],
  });

  // A whole sun cycle: four screens across a sky going from day to night.
  {
    const cycle: { moment: Moment; label: keyof typeof LABEL_NAMES }[] = [
      { moment: "sunrise", label: "pastrise" },
      { moment: "afternoon", label: "tilset" },
      { moment: "dusk", label: "pastset" },
      { moment: "night", label: "tilrise" },
    ];
    const width = HW / cycle.length;
    const body = [
      skies(
        cycle.map(({ moment }, i) => ({
          at: TIMES[moment],
          from: i * width,
          to: (i + 1) * width,
          clouds:
            i === 0
              ? [
                  {
                    image: "cloud-1" as const,
                    x: 20,
                    y: 590,
                    w: 220,
                    opacity: 0.6,
                  },
                ]
              : i === 1
                ? [
                    {
                      image: "cloud-3" as const,
                      x: 150,
                      y: 560,
                      w: 300,
                      opacity: 0.6,
                    },
                  ]
                : [],
        })),
        HH,
        220,
        {
          starScale: 1.4,
          starDensity: 3,
          clear: [
            { x: 900, y: 70, w: 520, h: 60 },
            { x: 0, y: 580, w: HW, h: 90 },
          ],
        },
      ),
    ];
    const day = inkFor(TIMES.sunrise, { x: 0.5, y: 0.2 });
    const night = inkFor(TIMES.night, { x: 0.5, y: 0.2 });
    body.push(
      mark(82, 92, 44),
      text("Horizon Time", 122, 107, { size: 30, weight: 800, fill: day.ink }),
      text("Your day, sunrise to sunrise.", 60, 172, {
        size: 46,
        weight: 800,
        fill: day.ink,
      }),
      text("Four counts, one for each part of the day.", 1380, 107, {
        size: 24,
        weight: 600,
        anchor: "end",
        fill: night.soft,
        opacity: night.softOpacity,
      }),
    );
    cycle.forEach(({ moment, label }, i) => {
      const f = face(moment);
      const x = width * (i + 0.5);
      const ink = inkFor(TIMES[moment], { x: 0.5, y: 0.9 });
      body.push(
        place(bareScreen(f), x, 410, 0.56),
        text(LABEL_NAMES[label], x, 614, {
          size: 28,
          weight: 800,
          anchor: "middle",
          fill: ink.ink,
        }),
        text(inWords(f).replace(/^.* (since|until)/, "$1"), x, 650, {
          size: 20,
          weight: 600,
          anchor: "middle",
          fill: ink.soft,
          opacity: ink.softOpacity,
        }),
      );
    });
    await save("hero/4-cycle", HW, HH, body.join(""), HERO_BUDGET);
  }

  // Day and night: two watches on a sky turning from one to the other.
  {
    const body = [
      skies(
        [
          {
            at: TIMES.afternoon,
            from: 0,
            to: 640,
            clouds: [
              { image: "cloud-3", x: -60, y: 470, w: 460, opacity: 0.65 },
              { image: "cloud-1", x: 560, y: 610, w: 220, opacity: 0.55 },
            ],
          },
          {
            at: TIMES.night,
            from: 640,
            to: 1440,
          },
        ],
        HH,
        200,
        {
          starScale: 1.5,
          starDensity: 2.2,
          clear: [{ x: 1020, y: 540, w: 400, h: 140 }],
        },
      ),
    ];
    const day = inkFor(TIMES.afternoon, { x: 0.2, y: 0.2 });
    const night = inkFor(TIMES.night, { x: 0.8, y: 0.8 });
    body.push(
      place(watch(face("afternoon")), 380, 400, 0.78),
      place(watch(face("night"), { finish: "graphite" }), 900, 320, 0.78),
      mark(82, 92, 44),
      text("Horizon Time", 122, 107, { size: 30, weight: 800, fill: day.ink }),
      text("Clouds by day.", 1380, 600, {
        size: 46,
        weight: 800,
        anchor: "end",
        fill: night.ink,
      }),
      text("Stars by night.", 1380, 656, {
        size: 46,
        weight: 800,
        anchor: "end",
        fill: night.ink,
      }),
    );
    await save("hero/5-day-night", HW, HH, body.join(""), HERO_BUDGET);
  }
}

/* ── Cover: 500×500 ─────────────────────────────────────────────────────── */

async function covers() {
  const C = 500;
  const box = { x: 0, y: 0, w: C, h: C };

  await save(
    "cover/1-sunrise",
    C,
    C,
    sky(TIMES.sunrise, box, {
      clouds: [
        { image: "cloud-3", x: -60, y: 330, w: 260, opacity: 0.6 },
        { image: "cloud-1", x: 330, y: 20, w: 180, opacity: 0.55 },
      ],
    }).svg + place(watch(face("sunrise")), 250, 250, 0.68),
    COVER_BUDGET,
  );

  await save(
    "cover/2-night",
    C,
    C,
    sky(TIMES.night, box, { starScale: 1.1, starDensity: 4 }).svg +
      place(watch(face("night"), { finish: "graphite" }), 250, 250, 0.68),
    COVER_BUDGET,
  );

  // The mark and the name, on the sky as the sun sets.
  {
    const ink = inkFor(TIMES.sunset, { x: 0.5, y: 0.7 });
    await save(
      "cover/3-mark",
      C,
      C,
      sky(TIMES.sunset, box, {
        clouds: [
          { image: "cloud-3", x: 280, y: 40, w: 260, opacity: 0.55 },
          { image: "cloud-1", x: -40, y: 360, w: 200, opacity: 0.5 },
        ],
      }).svg +
        mark(250, 205, 190) +
        text("Horizon Time", 250, 385, {
          size: 56,
          weight: 800,
          anchor: "middle",
          fill: ink.ink,
        }),
      COVER_BUDGET,
    );
  }

  // Four screens, one for each part of the day.
  {
    const quarters: Moment[] = ["sunrise", "afternoon", "dusk", "night"];
    await save(
      "cover/4-quarters",
      C,
      C,
      `<rect width="${C}" height="${C}" fill="#0c0e17"/>` +
        sky(TIMES.night, box, { starScale: 0.8, starDensity: 2 }).svg +
        quarters
          .map((moment, i) =>
            place(
              bareScreen(face(moment)),
              130 + (i % 2) * 240,
              130 + Math.floor(i / 2) * 240,
              0.46,
            ),
          )
          .join(""),
      COVER_BUDGET,
    );
  }
}

/* ── Screens: under 150 KB ──────────────────────────────────────────────── */

async function screens() {
  // The screen as the watch shows it, at its own 454 pixels.
  const bare: [string, Moment, boolean][] = [
    ["1-sunrise", "sunrise", false],
    ["2-morning", "morning", false],
    ["3-afternoon", "afternoon", false],
    ["4-sunset", "sunset", false],
    ["5-dusk", "dusk", false],
    ["6-night", "night", false],
    ["7-always-on", "night", true],
  ];
  for (const [name, moment, asleep] of bare) {
    await save(
      `screen/bare/${name}`,
      SCREEN,
      SCREEN,
      `<rect width="${SCREEN}" height="${SCREEN}" fill="#000"/>${face(moment, asleep).svg}`,
      SCREEN_BUDGET,
    );
  }

  // The watch on its strap, on the sky it shows.
  const S = 800;
  const box = { x: 0, y: 0, w: S, h: S };
  const onWrist: [
    string,
    Moment,
    Strap,
    keyof typeof FINISHES,
    BackdropCloud[],
  ][] = [
    [
      "1-sunrise",
      "sunrise",
      STRAPS.midnight,
      "titanium",
      [
        { image: "cloud-3", x: -80, y: 520, w: 340, opacity: 0.6 },
        { image: "cloud-1", x: 600, y: 80, w: 220, opacity: 0.55 },
      ],
    ],
    [
      "2-afternoon",
      "afternoon",
      STRAPS.slate,
      "titanium",
      [
        { image: "cloud-3", x: 560, y: 470, w: 340, opacity: 0.65 },
        { image: "cloud-1", x: -40, y: 90, w: 220, opacity: 0.6 },
      ],
    ],
    [
      "3-sunset",
      "sunset",
      STRAPS.rose,
      "titanium",
      [
        { image: "cloud-3", x: -100, y: 60, w: 330, opacity: 0.55 },
        { image: "cloud-1", x: 610, y: 560, w: 210, opacity: 0.5 },
      ],
    ],
    ["4-night", "night", STRAPS.sand, "graphite", []],
  ];
  for (const [name, moment, strap, finish, clouds] of onWrist) {
    await save(
      `screen/watch/${name}`,
      S,
      S,
      sky(TIMES[moment], box, { clouds, starScale: 1.1, starDensity: 3 }).svg +
        place(watch(face(moment), { strap, finish }), 400, 400, 1.0),
      SCREEN_BUDGET,
    );
  }

  // The watch with a line on what it shows.
  const explained: [string, Moment, boolean, string, string][] = [
    ["1-past-rise", "sunrise", false, "", ""],
    ["2-til-set", "afternoon", false, "", ""],
    ["3-past-set", "dusk", false, "", ""],
    ["4-til-rise", "night", false, "", ""],
    [
      "5-ring",
      "afternoon",
      false,
      "The ring is the day",
      "Black from sunrise to sunset, white through the night",
    ],
    [
      "6-always-on",
      "night",
      true,
      "Always on",
      "A dim, burn-in safe face with your wrist down",
    ],
  ];
  for (const [name, moment, asleep, title, subtitle] of explained) {
    const f = face(moment, asleep);
    const at = TIMES[moment];
    const ink = asleep
      ? { ink: "#ffffff", soft: "#ffffff", softOpacity: 0.7 }
      : inkFor(at, { x: 0.5, y: 0.1 });
    const heading = title || LABEL_NAMES[f.reading.label];
    const sub = subtitle || `${initialsOf(f)} · ${inWords(f)}`;
    const background = asleep
      ? `<rect width="${S}" height="${S}" fill="#000"/>`
      : sky(at, box, {
          starScale: 1.1,
          starDensity: 3,
          clear: [{ x: 0, y: 20, w: S, h: 160 }],
          clouds:
            moment === "night"
              ? []
              : [
                  { image: "cloud-3", x: -90, y: 600, w: 320, opacity: 0.6 },
                  { image: "cloud-1", x: 610, y: 640, w: 200, opacity: 0.55 },
                ],
        }).svg;
    await save(
      `screen/explained/${name}`,
      S,
      S,
      background +
        text(heading, 400, 96, {
          size: 58,
          weight: 800,
          anchor: "middle",
          fill: ink.ink,
        }) +
        text(sub, 400, 148, {
          size: sub.length > 44 ? 25 : 30,
          weight: 600,
          anchor: "middle",
          fill: ink.soft,
          opacity: ink.softOpacity,
        }) +
        place(
          watch(f, {
            shadow: asleep ? 0 : 0.45,
            finish: moment === "night" ? "graphite" : "titanium",
          }),
          400,
          488,
          0.9,
        ),
      SCREEN_BUDGET,
    );
  }
}

const initialsOf = (f: Face) =>
  ({ pastrise: "PR", tilset: "TS", pastset: "PS", tilrise: "TR" })[
    f.reading.label
  ];

/* ── On photographs ─────────────────────────────────────────────────────── */

/**
 * Photographs of watches, each with its screen measured and its moment
 * chosen to match the light it was taken in: twilight for twilight, day
 * for day. They're in store/photos/ (photos/README.md says what each is
 * and where it came from), as lossless WebP; an image whose photo isn't
 * there, or isn't the size its screen was measured on, is skipped.
 *
 * Each screen's ellipse is a least-squares fit to its edge, found along
 * rays from its centre (where the display meets the black ring or the
 * bezel round it) and checked against the photo at high zoom; its turn is
 * read from the text on the photo's own screen. Each grade's black and
 * white are the photo's own screen's: its darkest, and its brightest
 * white text, lifted a little for the blur that thins it.
 */
const PHOTO_DIR = here("photos/");
const PHOTOS = {
  // A boardwalk across a bog, the sky pink before sunrise. The sweater's
  // cuff laps over the screen's left edge.
  bog: {
    size: [874, 658],
    // James's fit, from the fitting tool.
    screen: {
      ellipse: { cx: 293.61, cy: 390.3, rx: 61.5, ry: 55.75, tilt: 11.37 },
      turn: -1.36,
      occluders: [
        [
          [150, 330],
          [231, 350],
          [232.5, 370],
          [233.3, 380],
          [234.6, 390],
          [236.25, 400],
          [239.2, 410],
          [242.5, 420],
          [245, 430],
          [246.7, 440],
          [248, 450],
          [250, 470],
          [150, 470],
        ],
      ],
      feather: 6,
    },
    moment: "dawn",
    grade: {
      black: [10, 14, 32],
      white: [140, 153, 192],
      gamma: 1.19,
      saturation: 1.5,
      softness: 0,
      grain: 1.65,
      grainSize: 0.3,
      sheen: 0.14,
      margin: 0.01,
      jpeg: 100,
      glow: 0.09,
      glowRadius: 2,
      glare: {
        color: [246, 192, 172],
        from: 71,
        strength: 0.14,
        reach: 0.35,
        streak: 0.05,
        streakAt: 0.45,
        streakWidth: 0.06,
      },
    },
  },
  // Checking a watch at the beach, by day, the watch turned well over. Its
  // own screen is memory-in-pixel, which shows grey in daylight; the 965's
  // lights itself, so the grade is the photo's black, lifted by the
  // daylight on the glass, and a white near the photo's highlights, in
  // their colour.
  beach: {
    size: [988, 674],
    screen: {
      ellipse: { cx: 359, cy: 332.7, rx: 61, ry: 60.3, tilt: 0 },
      turn: -60,
    },
    moment: "afternoon",
    grade: {
      black: [22, 21, 26],
      white: [176, 173, 176],
      saturation: 0.92,
      softness: 0.9,
      grain: 1.5,
      grainSize: 0.8,
      glare: {
        color: [250, 248, 245],
        from: 15,
        strength: 0.16,
        reach: 0.4,
        streak: 0.08,
        streakAt: 0.4,
        streakWidth: 0.07,
      },
      jpeg: 72,
      sheen: 0.04,
      margin: 0.04,
    },
  },
  // A forest trail in soft daylight.
  trail: {
    size: [954, 632],
    screen: {
      ellipse: { cx: 475.04, cy: 340.81, rx: 74.54, ry: 63.39, tilt: 47.85 },
      turn: -3.8,
    },
    moment: "morning",
    grade: {
      black: [5, 7, 6],
      white: [168, 176, 178],
      saturation: 0.9,
      softness: 0.9,
      grain: 1.6,
      grainSize: 0.8,
      glare: {
        color: [226, 233, 233],
        from: 0,
        strength: 0.13,
        reach: 0.35,
        streak: 0.05,
        streakAt: 0.42,
        streakWidth: 0.06,
      },
      jpeg: 70,
      sheen: 0.03,
      margin: 0.05,
    },
  },
  // City lights at the blue hour after sunset: a lit screen in the dark,
  // seen through the camera's cool balance, glowing a little.
  city: {
    size: [832, 626],
    screen: {
      ellipse: { cx: 290.36, cy: 355.93, rx: 32.22, ry: 32.72, tilt: 43.57 },
      turn: 5,
    },
    moment: "dusk",
    grade: {
      black: [4, 7, 28],
      white: [140, 155, 208],
      saturation: 0.9,
      softness: 1.0,
      grain: 1.8,
      grainSize: 0.9,
      glare: {
        color: [255, 200, 150],
        from: 300,
        strength: 0.07,
        reach: 0.3,
      },
      jpeg: 70,
      margin: 0.04,
      glow: 0.3,
      glowRadius: 2.5,
      unglow: 1.1,
      unglowRadius: 3.5,
    },
  },
  // The watch alone, standing on a mat, in cool daylight. Its own screen is
  // memory-in-pixel too, so its white is the photo's cool highlights, a
  // little under them, as a lit screen's in that light.
  tactix: {
    size: [1030, 690],
    screen: {
      // The bezel's inner edge, 1.5 px in, for the black margin of the
      // lens inside it.
      ellipse: { cx: 494.31, cy: 373.87, rx: 134.47, ry: 136.13, tilt: 74.92 },
      turn: 0,
    },
    moment: "afternoon",
    grade: {
      black: [9, 13, 23],
      white: [166, 176, 194],
      saturation: 0.92,
      softness: 1.0,
      grain: 1.4,
      grainSize: 0.7,
      glare: {
        color: [236, 241, 250],
        from: 315,
        strength: 0.14,
        reach: 0.35,
        streak: 0.1,
        streakAt: 0.3,
        streakWidth: 0.05,
      },
      jpeg: 78,
      sheen: 0.04,
      margin: 0.025,
    },
  },
} as const satisfies Record<
  string,
  {
    size: readonly [number, number];
    screen: Screen;
    moment: Moment;
    grade: Grade;
  }
>;
type PhotoName = keyof typeof PHOTOS;

/** Whether a photo is there, at the size its screen was measured on. */
async function hasPhoto(name: PhotoName) {
  const file = `${PHOTO_DIR}${name}.webp`;
  if (!existsSync(file)) return false;
  const { width, height } = await sharp(file).metadata();
  const [w, h] = PHOTOS[name].size;
  if (width !== w || height !== h) {
    console.warn(`${file} is ${width}×${height}, not ${w}×${h}: skipped`);
    return false;
  }
  return true;
}

/**
 * The part of a photo `crop` (in the photo's pixels) covers, scaled to
 * w×h, with the face for `moment` on its screen: scaled first, so the
 * face is warped at the size it's seen at, and graded there. With
 * `debug`, its matte instead, in magenta.
 */
async function photoWith(
  name: PhotoName,
  crop: Box,
  w: number,
  h: number,
  moment: Moment = PHOTOS[name].moment,
  debug = false,
) {
  const full = await composited(name, moment, debug);
  return sharp(full)
    .extract({
      left: Math.round(crop.x),
      top: Math.round(crop.y),
      width: Math.round(crop.w),
      height: Math.round(crop.h),
    })
    .resize(w, h, { kernel: "lanczos3" })
    .png()
    .toBuffer();
}

/** Each photo with each moment's face in it, at the photo's own size, so
    the face is warped, grained and compressed at the resolution the photo
    was, and is scaled up with it after. Made once each. */
const composites = new Map<string, Promise<Buffer>>();
function composited(name: PhotoName, moment: Moment, debug: boolean) {
  const key = `${name} ${moment} ${debug}`;
  let made = composites.get(key);
  if (!made) {
    const photo = PHOTOS[name];
    const face = drawFace({
      at: TIMES[moment],
      place: PLACE,
      zone: ZONE,
      unclipped: true,
      ring: false,
    });
    made = intoPhoto(
      `${PHOTO_DIR}${name}.webp`,
      photo.screen as Screen,
      face,
      photo.grade as Grade,
      debug,
    ).then((image) => image.png().toBuffer());
    composites.set(key, made);
  }
  return made;
}

/** A square crop of `size` photo pixels centred on (x, y). */
const square = (x: number, y: number, size: number): Box => ({
  x: x - size / 2,
  y: y - size / 2,
  w: size,
  h: size,
});

async function photoImages() {
  const present = new Set<PhotoName>();
  for (const name of Object.keys(PHOTOS) as PhotoName[]) {
    if (await hasPhoto(name)) present.add(name);
  }
  if (present.size === 0) {
    console.log(`No photos in ${PHOTO_DIR}: none set on photographs.`);
    return;
  }

  // With STORE_MATTES=1, each screen's matte and the face in it, side by
  // side, six times the photo's size, to check a fit by.
  if (process.env.STORE_MATTES) {
    mkdirSync(OUT + "mattes", { recursive: true });
    for (const name of present) {
      const { ellipse } = PHOTOS[name].screen;
      const half = Math.max(ellipse.rx, ellipse.ry) + 12;
      const crop = square(ellipse.cx, ellipse.cy, Math.round(half * 2));
      crop.x = Math.round(crop.x);
      crop.y = Math.round(crop.y);
      const zoom = Math.round(crop.w * 6);
      const [matte, comp] = await Promise.all([
        photoWith(name, crop, zoom, zoom, undefined, true),
        photoWith(name, crop, zoom, zoom),
      ]);
      await sharp({
        create: {
          width: zoom * 2,
          height: zoom,
          channels: 3,
          background: "#000",
        },
      })
        .composite([
          { input: matte, left: 0, top: 0 },
          { input: comp, left: zoom, top: 0 },
        ])
        .png()
        .toFile(`${OUT}mattes/${name}.png`);
    }
  }

  // Heroes, 1440×720, the words on a haze of the photo's own sky, so the
  // trees or the lights behind them don't break them up.
  const haze = (
    id: string,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    color: string,
    opacity: number,
  ) =>
    `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${rx}" gradientTransform="translate(${cx} ${cy}) scale(1 ${ry / rx}) translate(${-cx} ${-cy})"><stop offset="0" stop-color="${color}" stop-opacity="${opacity}"/><stop offset="0.55" stop-color="${color}" stop-opacity="${opacity * 0.75}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient><rect width="${HW}" height="${HH}" fill="url(#${id})"/>`;
  if (present.has("bog")) {
    const under = await photoWith(
      "bog",
      { x: 0, y: 95, w: 874, h: 437 },
      HW,
      HH,
    );
    const ink = "#2b1720";
    await save(
      "hero/6-photo-dawn",
      HW,
      HH,
      [
        haze("dawn-haze", 1090, 80, 600, 220, "#f2ab90", 0.82),
        mark(780, 70, 36),
        text("Horizon Time", 812, 83, { size: 26, weight: 800, fill: ink }),
        text("Time, counted from the sun.", 760, 148, {
          size: 44,
          weight: 800,
          fill: ink,
        }),
      ].join(""),
      HERO_BUDGET,
      under,
    );
  }
  if (present.has("city")) {
    const under = await photoWith(
      "city",
      { x: 0, y: 130, w: 832, h: 416 },
      HW,
      HH,
    );
    await save(
      "hero/7-photo-dusk",
      HW,
      HH,
      [
        haze("dusk-haze", 1150, 190, 600, 250, "#0a1022", 0.78),
        mark(902, 112, 40),
        text("Horizon Time", 938, 126, {
          size: 28,
          weight: 800,
          fill: "#ffffff",
        }),
        text("Minutes since", 880, 206, {
          size: 60,
          weight: 800,
          fill: "#ffffff",
        }),
        text("sunset, at a glance.", 880, 272, {
          size: 60,
          weight: 800,
          fill: "#ffffff",
        }),
      ].join(""),
      HERO_BUDGET,
      under,
    );
  }

  // Covers, 500×500.
  if (present.has("tactix")) {
    await save(
      "cover/5-photo-day",
      500,
      500,
      "",
      COVER_BUDGET,
      await photoWith("tactix", square(496, 376, 560), 500, 500),
    );
  }
  if (present.has("bog")) {
    await save(
      "cover/6-photo-dawn",
      500,
      500,
      "",
      COVER_BUDGET,
      await photoWith("bog", { x: 120, y: 160, w: 380, h: 380 }, 500, 500),
    );
  }

  // Screens, under 150 KB: each photo in its own light, then the watch
  // alone through a day.
  const P = 640;
  const crops: [string, PhotoName, Box][] = [
    ["1-dawn", "bog", { x: 80, y: 60, w: 420, h: 420 }],
    ["2-day-beach", "beach", square(360, 330, 330)],
    ["3-day-trail", "trail", square(470, 345, 340)],
    ["4-dusk", "city", { x: 180, y: 248, w: 220, h: 220 }],
  ];
  for (const [file, name, crop] of crops) {
    if (!present.has(name)) continue;
    await save(
      `screen/photo/${file}`,
      P,
      P,
      "",
      SCREEN_BUDGET,
      await photoWith(name, crop, P, P),
    );
  }
  if (present.has("tactix")) {
    const day: Moment[] = ["sunrise", "afternoon", "sunset", "dusk", "night"];
    for (const [i, moment] of day.entries()) {
      await save(
        `screen/product/${i + 1}-${moment}`,
        P,
        P,
        "",
        SCREEN_BUDGET,
        await photoWith("tactix", square(496, 376, 560), P, P, moment),
      );
    }
  }
}

/* ── Run ────────────────────────────────────────────────────────────────── */

/**
 * With STORE_EDITOR=1, only the bundle the fitting tool loads, in
 * build/store/editor/: each moment's face as the photos take it (unclipped,
 * no ring) at twice the screen's size, the photos, and their fits as
 * PHOTOS has them, and the tool itself (editor.html), which lets a person
 * do the last of a fit by hand and gives each fit back in PHOTOS' own
 * shape, both as code to copy and in its own database.
 */
if (process.env.STORE_EDITOR) {
  const dir = OUT + "editor/";
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir + "faces", { recursive: true });
  mkdirSync(dir + "photos", { recursive: true });
  for (const moment of Object.keys(MOMENTS) as Moment[]) {
    const face = drawFace({
      at: TIMES[moment],
      place: PLACE,
      zone: ZONE,
      unclipped: true,
      ring: false,
    });
    const size = SCREEN * 2;
    await sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${SCREEN} ${SCREEN}">${face.svg}</svg>`,
      ),
    )
      .flatten({ background: "#000" })
      .png()
      .toFile(`${dir}faces/${moment}.png`);
  }
  const photos: Record<string, unknown> = {};
  for (const name of Object.keys(PHOTOS) as PhotoName[]) {
    if (!(await hasPhoto(name))) continue;
    copyFileSync(`${PHOTO_DIR}${name}.webp`, `${dir}photos/${name}.webp`);
    photos[name] = PHOTOS[name];
  }
  writeFileSync(
    dir + "config.json",
    JSON.stringify(
      {
        screen: SCREEN,
        moments: Object.fromEntries(
          (Object.keys(MOMENTS) as Moment[]).map((moment) => {
            const reading = horizonTime(TIMES[moment], PLACE)!;
            return [moment, `${reading.display} ${reading.label}`];
          }),
        ),
        photos,
      },
      null,
      2,
    ),
  );
  copyFileSync(here("editor.html"), dir + "index.html");
  console.log(`The fitting tool's bundle is in ${dir}`);
  process.exit(0);
}

/**
 * With STORE_PSD=1, only each photo's composite as a layered Photoshop
 * file (psd.ts), in build/store/psd/, every moment's face in it as a
 * smart object and the photo's own moment shown.
 */
if (process.env.STORE_PSD) {
  const dir = OUT + "psd/";
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const faces = (Object.keys(MOMENTS) as Moment[]).map((moment) => {
    const reading = horizonTime(TIMES[moment], PLACE)!;
    return {
      name: `${moment} ${reading.display} ${reading.label}`,
      moment,
      face: drawFace({
        at: TIMES[moment],
        place: PLACE,
        zone: ZONE,
        unclipped: true,
        ring: false,
      }),
    };
  });
  for (const name of Object.keys(PHOTOS) as PhotoName[]) {
    if (!(await hasPhoto(name))) continue;
    const photo = PHOTOS[name];
    const psd = await photoPsd(
      `${PHOTO_DIR}${name}.webp`,
      photo.screen as Screen,
      photo.grade as Grade,
      faces,
      faces.find((f) => f.moment === photo.moment)!.name,
    );
    writeFileSync(`${dir}${name}.psd`, psd);
    console.log(`${dir}${name}.psd ${(psd.length / 1e6).toFixed(1)} MB`);
  }
  process.exit(0);
}

for (const dir of ["hero", "cover", "screen", "svg"]) {
  rmSync(OUT + dir, { recursive: true, force: true });
}
await heroes();
await covers();
await screens();
await photoImages();

for (const [moment, at] of Object.entries(TIMES)) {
  const reading = horizonTime(at, PLACE)!;
  const other = horizonFlipside(at, PLACE)!;
  console.log(
    `${moment.padEnd(10)} ${at.toISOString()}  ${reading.display} ${reading.label} (${other.display} ${other.label})`,
  );
}
for (const { file, bytes, w, h } of written) {
  console.log(
    `${file.padEnd(34)} ${`${w}×${h}`.padEnd(9)} ${(bytes / 1000).toFixed(0).padStart(5)} KB`,
  );
}
console.log(`\n${written.length} images in ${OUT}`);
