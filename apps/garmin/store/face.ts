/**
 * The watch face as an SVG, drawn as the Forerunner 965 draws it, for the
 * Store's images (render.ts). Every number here is the face's own:
 *
 * - the sky is the site's (`apps/web/src/lib/sky.ts`, which `Sky.mc` ports),
 *   painted as `SkyPainter.mc` paints it: the glow, the first STAR_COUNT
 *   stars at the face's sizes, and the clouds as their traced outlines
 *   (`source/CloudShapes.mc`), shade under a lighter body, where the clock's
 *   seconds have drifted them;
 * - the reading is the specification's (`packages/horizon-time`), laid out
 *   by `HorizonTimeView.mc` and `ReadingLine.mc`'s arithmetic from the
 *   bitmap fonts' own metrics (`resources/fonts/*.fnt`), each glyph drawn
 *   from the Nunito outline `scripts/fonts.mjs` rasterised it from, at the
 *   same size and pen position, so it scales up sharp;
 * - the ring is `PhaseRing.mc`'s.
 *
 * So an image here is a frame the watch would show at that moment and
 * place. When the face's drawing changes, change this with it.
 *
 * Coordinates are the screen's pixels, 454 across. The face is returned as
 * an SVG group, clipped to the round screen, for render.ts to place.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import opentype from "opentype.js";
import {
  horizonFlipside,
  horizonTime,
  type HorizonCoordinates,
  type HorizonTime,
} from "../../../packages/horizon-time/src/horizon-time.ts";
import {
  CLOUDS,
  DRIFT_FROM,
  DRIFT_TO,
  STARS,
  skyAt,
  type Sky,
} from "../../web/src/lib/sky.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const require = createRequire(import.meta.url);

/** The 965's screen, in pixels across. */
export const SCREEN = 454;
const HALF = SCREEN / 2;

/* ── HorizonTimeView.mc ─────────────────────────────────────────────────── */

const INK_ALPHA = 0.96;
const MUTED_LIGHT_ALPHA = 0.55;
const MUTED_DARK_ALPHA = 0.62;
/** Graphics.COLOR_LT_GRAY, the reading asleep. */
const DIM_COLOR = 0xaaaaaa;
const GAP = 8;

/* ── PhaseRing.mc ───────────────────────────────────────────────────────── */

const RING_ALPHA = 0.96;

/* ── SkyPainter.mc ──────────────────────────────────────────────────────── */

const STAR_COUNT = 20;
const STAR_SCALE = 1.5;
const STAR_MIN_ALPHA = 4;
const BODY_SCALE = 0.9;
const BODY_RISE = 0.03;

/* ── Fonts ──────────────────────────────────────────────────────────────── */

/** Each of the face's fonts and the Nunito weight scripts/fonts.mjs drew
    it from; its size and metrics are read from its .fnt. */
const FONT_WEIGHTS = {
  ReadingDigits: 600,
  ReadingLabel: 700,
  Time: 600,
  DimDigits: 500,
} as const;
type FontId = keyof typeof FONT_WEIGHTS;

interface BitmapFont {
  face: opentype.Font;
  size: number;
  /** Ascent: the baseline's depth below the line's top. */
  base: number;
  /** The line's height: its glyphs' ink, top to bottom. */
  lineHeight: number;
  advance: Map<string, number>;
}

const faces = new Map<number, opentype.Font>();
/** Nunito at `weight`, as @fontsource/nunito ships it. */
export function nunito(weight: number): opentype.Font {
  let face = faces.get(weight);
  if (!face) {
    const bytes = readFileSync(
      require.resolve(
        `@fontsource/nunito/files/nunito-latin-${weight}-normal.woff`,
      ),
    );
    face = opentype.parse(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    );
    faces.set(weight, face);
  }
  return face;
}

const fonts = new Map<FontId, BitmapFont>();
function font(id: FontId): BitmapFont {
  let font = fonts.get(id);
  if (!font) {
    const fnt = readFileSync(here(`../resources/fonts/${id}.fnt`), "utf8");
    const number = (key: string) =>
      Number(new RegExp(`\\b${key}=(-?\\d+)`).exec(fnt)![1]);
    const advance = new Map<string, number>();
    for (const [, code, xadvance] of fnt.matchAll(
      /^char id=(\d+) .*xadvance=(\d+)/gm,
    )) {
      advance.set(String.fromCodePoint(Number(code)), Number(xadvance));
    }
    font = {
      face: nunito(FONT_WEIGHTS[id]),
      size: number("size"),
      base: number("base"),
      lineHeight: number("lineHeight"),
      advance,
    };
    fonts.set(id, font);
  }
  return font;
}

/** A path's SVG data. opentype.js 2.0's own toPathData writes some
    coordinates as NaN, so it's written here, to a hundredth of a pixel. */
export function pathData(path: opentype.Path) {
  const n = (v: number) => +v.toFixed(2);
  return path.commands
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
}

/** `text`'s width as Garmin measures it: its glyphs' advances. */
function textWidth(font: BitmapFont, text: string) {
  return [...text].reduce((sum, char) => sum + font.advance.get(char)!, 0);
}

/** `text` as one path, its pen starting at `x` on `baseline`, each glyph's
    outline where the bitmap font's glyph is drawn from. */
function textPath(font: BitmapFont, text: string, x: number, baseline: number) {
  let pen = x;
  let d = "";
  for (const char of text) {
    d += pathData(
      font.face.charToGlyph(char).getPath(pen, baseline, font.size),
    );
    pen += font.advance.get(char)!;
  }
  return d;
}

/** ReadingLine.mc: the digits and initials on one baseline, centred
    together on `middle`. */
function readingLine(digitsId: FontId, labelId: FontId, middle: number) {
  const digits = font(digitsId);
  const label = font(labelId);
  const space = label.advance.get(" ")!;
  const shift = digits.base - label.base;
  const digitsOffset = shift < 0 ? -shift : 0;
  const labelOffset = shift > 0 ? shift : 0;
  const height = Math.max(
    digitsOffset + digits.lineHeight,
    labelOffset + label.lineHeight,
  );
  const top = middle - Math.trunc(height / 2);
  return {
    top,
    height,
    path(x: number, display: string, initials: string) {
      const digitsWidth = textWidth(digits, display);
      const labelWidth = textWidth(label, initials);
      const left = x - Math.trunc((digitsWidth + space + labelWidth) / 2);
      return (
        textPath(digits, display, left, top + digitsOffset + digits.base) +
        textPath(
          label,
          initials,
          left + digitsWidth + space,
          top + labelOffset + label.base,
        )
      );
    },
  };
}

/** Text centred on (x, y) as Garmin's TEXT_JUSTIFY_CENTER | VCENTER draws
    it: on its width, and on its line's height. */
function centredText(font: BitmapFont, text: string, x: number, y: number) {
  const left = x - Math.trunc(textWidth(font, text) / 2);
  const top = y - Math.trunc(font.lineHeight / 2);
  return textPath(font, text, left, top + font.base);
}

/* ── Colour ─────────────────────────────────────────────────────────────── */

const toNumber = (hex: string) => parseInt(hex.slice(1), 16);
export const toHex = (rgb: number) => `#${rgb.toString(16).padStart(6, "0")}`;

/** Paint.mix: `from` moved `t` of the way to `to`, channel by channel. */
function mix(from: number, to: number, t: number) {
  const channel = (shift: number) => {
    const a = (from >> shift) & 0xff;
    const b = (to >> shift) & 0xff;
    return Math.trunc(a + (b - a) * t + 0.5) << shift;
  };
  return channel(16) | channel(8) | channel(0);
}

/** Paint.use's alpha, rounded to the 255 steps the watch has. */
const alpha = (a: number) =>
  +(Math.min(255, Math.max(0, Math.trunc(a * 255 + 0.5))) / 255).toFixed(4);

/* ── Clouds ─────────────────────────────────────────────────────────────── */

interface CloudShape {
  outline: [number, number][];
  shade: number;
  light: number;
  opacity: number;
}

/** CloudShapes.mc, read from the face's own source. */
const CLOUD_SHAPES: Record<string, CloudShape> = (() => {
  const source = readFileSync(here("../source/CloudShapes.mc"), "utf8");
  const shapes: Record<string, CloudShape> = {};
  for (const image of ["cloud-1", "cloud-3"]) {
    const name = image.toUpperCase().replace("-", "_");
    const outline = new RegExp(`${name}_OUTLINE = \\[([\\s\\S]*?)\\] as`).exec(
      source,
    )![1];
    const value = (key: string) =>
      new RegExp(`${name}_${key} = ([0-9a-fx.]+);`).exec(source)![1];
    shapes[image] = {
      outline: [...outline.matchAll(/\[([\d.]+), ([\d.]+)\]/g)].map(
        ([, x, y]) => [Number(x), Number(y)],
      ),
      shade: Number(value("SHADE")),
      light: Number(value("LIGHT")),
      opacity: Number(value("OPACITY")),
    };
  }
  return shapes;
})();

export interface PlacedCloud {
  image: string;
  opacity: number;
  left: number;
  top: number;
  width: number;
  outline: [number, number][];
  body: [number, number][];
  shown: boolean;
}

/* ── CloudDrift.mc ──────────────────────────────────────────────────────── */

/** CloudDrift.CYCLE, HEIGHT and OFF. */
const CYCLE = 660n;
const CLOUD_HEIGHT = 0.4525;
const CLOUD_OFF = 100;
const MASK = 0xffffffffn;

/** Sky.imul: Math.imul for two unsigned 32-bit values, as the watch works
    it out, in halves. */
function imul(a: bigint, b: bigint) {
  const low = a * (b & 0xffffn);
  const high = ((a * (b >> 16n)) & 0xffffn) << 16n;
  return (low + high) & MASK;
}

/** One cloud and its passes (CloudDrift.Track). */
interface Track {
  image: "cloud-1" | "cloud-3";
  /** Width, as a percentage of the screen's width, and opacity. */
  width: number;
  opacity: number;
  rows: number[];
  period: bigint;
  offset: bigint;
  /** Percent of the screen's width a second. */
  speed: number;
  seed: bigint;
}

/** CloudDrift.tracks: the site's four clouds, and a fifth, smaller. */
const TRACKS: Track[] = (() => {
  const rows = [
    [15, 21, 27, 67, 73, 79, 47],
    [11, 16, 21, 66, 71, 76, 43],
    [16, 23, 29, 67, 74, 80],
    [13, 20, 26, 67, 73, 79, 46],
    [12, 18, 24, 66, 72, 78, 47],
  ];
  const passes = [1, 2, 1, 1, 1];
  const offsets = [0, 301, 42, 420, 384];
  const clouds = [
    ...CLOUDS,
    { image: "cloud-3" as const, width: 11, opacity: 0.4 },
  ];
  return clouds.map((cloud, i) => ({
    image: cloud.image,
    width: cloud.width,
    opacity: cloud.opacity,
    rows: rows[i],
    period: CYCLE / BigInt(passes[i]),
    offset: BigInt(offsets[i]),
    speed: (DRIFT_TO - DRIFT_FROM) / Math.round(10800 / cloud.width),
    seed: imul(BigInt(i + 1), 0x9e3779b1n),
  }));
})();

/** Track.pass: the pass `seconds` falls in, rounded down. */
function pass(track: Track, seconds: bigint) {
  const since = seconds - track.offset;
  let index = since / track.period;
  if (since < index * track.period) index -= 1n;
  return index;
}

/** Track.top: the row a pass takes, by murmur3's finalizer of its number. */
function rowOf(track: Track, number: bigint) {
  let h = (number & MASK) ^ track.seed;
  h = imul(h ^ (h >> 16n), 0x85ebca6bn);
  h = imul(h ^ (h >> 13n), 0xc2b2ae35n);
  h = h ^ (h >> 16n);
  return track.rows[Number(h % BigInt(track.rows.length))];
}

/** Track.left: its left edge `into` seconds into a pass at `top`, as a
    percentage of the screen's width, or CLOUD_OFF after it. */
function leftOf(track: Track, top: number, into: bigint) {
  const bottom = top + CLOUD_HEIGHT * track.width;
  const off = top > 50 ? top - 50 : bottom < 50 ? 50 - bottom : 0;
  const half = Math.sqrt(2500 - off * off);
  const from = 50 - half - track.width;
  const to = 50 + half;
  const at = from + track.speed * Number(into);
  return at < to ? at : CLOUD_OFF;
}

/** SkyPainter.cloudsAt: where each cloud is `seconds` (the clock's Unix
    seconds) into its drift, laid out as SkyPainter lays it. */
export function cloudsAt(seconds: number): PlacedCloud[] {
  const now = BigInt(Math.floor(seconds));
  return TRACKS.map((track) => {
    const number = pass(track, now);
    const row = rowOf(track, number);
    const into = now - track.offset - number * track.period;
    const left = (leftOf(track, row, into) / 100) * SCREEN;
    const width = (track.width / 100) * SCREEN;
    const top = (row / 100) * SCREEN;
    const outline = CLOUD_SHAPES[track.image].outline.map(
      ([x, y]) => [left + x * width, top + y * width] as [number, number],
    );
    const xs = outline.map(([x]) => x);
    const ys = outline.map(([, y]) => y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const rise = BODY_RISE * width;
    const body = outline.map(
      ([x, y]) =>
        [cx + (x - cx) * BODY_SCALE, cy + (y - cy) * BODY_SCALE - rise] as [
          number,
          number,
        ],
    );
    return {
      image: track.image,
      opacity: track.opacity,
      left,
      top,
      width,
      outline,
      body,
      shown: left < SCREEN && left + width > 0,
    };
  });
}

/** SkyPainter.isCovered: whether (x, y) is inside a shown cloud's outline. */
function isCovered(clouds: PlacedCloud[], x: number, y: number) {
  return clouds.some((cloud) => {
    if (!cloud.shown) return false;
    let inside = false;
    const points = cloud.outline;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [xi, yi] = points[i];
      const [xj, yj] = points[j];
      if (yi > y !== yj > y && x < xi + ((y - yi) * (xj - xi)) / (yj - yi)) {
        inside = !inside;
      }
    }
    return inside;
  });
}

/* ── Stars ──────────────────────────────────────────────────────────────── */

/** SkyPainter.sparkleOutline: four rays, sampled from the site's sparkle. */
const SPARKLE: [number, number][] = (() => {
  const steps = 4;
  const points: [number, number][] = [];
  for (let ray = 0; ray < 4; ray++) {
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const u = 1 - t;
      let x = 3 * u * u * t * 0.07 + 3 * u * t * t * 0.07 + t * t * t;
      let y = -u * u * u - 3 * u * u * t * 0.07 - 3 * u * t * t * 0.07;
      for (let q = 0; q < ray; q++) [x, y] = [-y, x];
      points.push([x, y]);
    }
  }
  return points;
})();

const points = (list: [number, number][]) =>
  list.map(([x, y]) => `${+x.toFixed(2)},${+y.toFixed(2)}`).join(" ");

/* ── The face ───────────────────────────────────────────────────────────── */

export interface FaceOptions {
  at: Date;
  place: HorizonCoordinates;
  /** The watch's time zone, for its clock: an IANA name. */
  zone: string;
  /** The always-on face, asleep, rather than the awake one. */
  asleep?: boolean;
  /** Leaves the face unclipped, its sky running past the round screen to
      the square's corners, for a matte to cut it (photo.ts). */
  unclipped?: boolean;
  /** Leaves out the phase ring, for a photo, where its hard edge round the
      screen would show every pixel the matte is off by. */
  ring?: boolean;
}

export interface Face {
  /** The face as an SVG group, the screen's size, clipped round. */
  svg: string;
  sky: Sky;
  reading: HorizonTime;
  /** The clock's time, as the face shows it. */
  clock: string;
  clouds: PlacedCloud[];
}

let faceCount = 0;

export function drawFace({
  at,
  place,
  zone,
  asleep = false,
  unclipped = false,
  ring: withRing = true,
}: FaceOptions): Face {
  const id = `face${faceCount++}`;
  const reading = horizonTime(at, place);
  const flipside = horizonFlipside(at, place);
  if (!reading || !flipside) {
    throw new Error(`No Horizon Time at ${at.toISOString()} there`);
  }
  const sky = skyAt(at, place);
  const clock = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);

  // The crossings either side: the one counted from and the one counted to.
  const [previous, next] =
    reading.direction === "elapsed" ? [reading, flipside] : [flipside, reading];
  const isDay = previous.crossingKind === "sunrise";
  const fraction =
    (at.getTime() - previous.crossing.getTime()) /
    (next.crossing.getTime() - previous.crossing.getTime());
  const sweep = Math.min(360, Math.max(0, 360 * fraction));

  const initials = (
    { pastrise: "PR", tilset: "TS", pastset: "PS", tilrise: "TR" } as const
  )[reading.label];

  // HorizonTimeView.onLayout.
  const time = font("Time");
  const middle = Math.trunc((SCREEN - (GAP + time.lineHeight)) / 2);
  const line = readingLine("ReadingDigits", "ReadingLabel", middle);
  const timeY = line.top + line.height + GAP + Math.trunc(time.lineHeight / 2);
  const dimLine = readingLine("DimDigits", "Time", middle);

  const clouds = cloudsAt(Math.floor(at.getTime() / 1000));
  const parts: string[] = [];

  if (asleep) {
    // drawAsleep: grey on black, the ring's tones swapped, striped.
    parts.push(`<rect width="${SCREEN}" height="${SCREEN}" fill="#000"/>`);
    parts.push(
      `<path d="${dimLine.path(HALF, reading.display, initials)}" fill="${toHex(DIM_COLOR)}"/>`,
    );
    const dimTime = mix(0, DIM_COLOR, MUTED_DARK_ALPHA / INK_ALPHA);
    parts.push(
      `<path d="${centredText(time, clock, HALF, timeY)}" fill="${toHex(dimTime)}"/>`,
    );
    if (withRing) {
      parts.push(
        isDay
          ? ring(0, sweep, toHex(DIM_COLOR), 1)
          : ring(sweep, 360, toHex(DIM_COLOR), 1),
      );
    }
    const first = Math.floor(at.getTime() / 60000) % 2;
    parts.push(
      `<pattern id="${id}-stripes" width="${SCREEN}" height="2" patternUnits="userSpaceOnUse" y="${first}"><rect width="${SCREEN}" height="1" fill="#000"/></pattern>`,
      `<rect width="${SCREEN}" height="${SCREEN}" fill="url(#${id}-stripes)"/>`,
    );
  } else {
    // The glow: SkyPainter paints it in rings round the sun's place, blended
    // in gamma-encoded sRGB, as this gradient is.
    const { x, y, reach } = sky.glowCentre;
    parts.push(
      `<radialGradient id="${id}-glow" gradientUnits="userSpaceOnUse" cx="${x * SCREEN}" cy="${y * SCREEN}" r="${reach * SCREEN}">${sky.glow
        .map(
          (stop, i) =>
            `<stop offset="${+(i / (sky.glow.length - 1)).toFixed(4)}" stop-color="${stop}"/>`,
        )
        .join("")}</radialGradient>`,
      `<rect width="${SCREEN}" height="${SCREEN}" fill="url(#${id}-glow)"/>`,
    );

    // The stars, but behind a cloud.
    if (sky.stars > 0) {
      for (const star of STARS.slice(0, STAR_COUNT)) {
        const a = star.brightness * sky.stars;
        if (a * 255 < STAR_MIN_ALPHA) continue;
        const x = Math.trunc((star.left / 100) * SCREEN);
        const y = Math.trunc((star.top / 100) * SCREEN);
        if (isCovered(clouds, x, y)) continue;
        const radius = Math.max(1, Math.trunc((star.size * STAR_SCALE) / 2));
        if (star.sparkle) {
          parts.push(
            `<circle cx="${x}" cy="${y}" r="${Math.trunc(radius / 2)}" fill="${star.tint}" fill-opacity="${alpha(a * 0.25)}"/>`,
            `<polygon points="${points(SPARKLE.map(([px, py]) => [x + px * radius, y + py * radius]))}" fill="${star.tint}" fill-opacity="${alpha(a)}"/>`,
          );
        } else {
          parts.push(
            `<circle cx="${x}" cy="${y}" r="${radius * 2}" fill="${star.tint}" fill-opacity="${alpha(a * 0.2)}"/>`,
            `<circle cx="${x}" cy="${y}" r="${radius}" fill="${star.tint}" fill-opacity="${alpha(a)}"/>`,
          );
        }
      }
    }

    // The clouds: the outline in the image's shade, its body in its light.
    clouds.forEach((placed) => {
      if (!placed.shown) return;
      const shape = CLOUD_SHAPES[placed.image];
      const a = alpha(placed.opacity * sky.clouds * shape.opacity);
      parts.push(
        `<polygon points="${points(placed.outline)}" fill="${toHex(shape.shade)}" fill-opacity="${a}"/>`,
        `<polygon points="${points(placed.body)}" fill="${toHex(shape.light)}" fill-opacity="${a}"/>`,
      );
    });

    // The ink: black or white by the sky's scheme, seen through the sky
    // behind the reading.
    const ground = toNumber(sky.color);
    const isLight = sky.scheme === "light";
    const ink = isLight ? 0x000000 : 0xffffff;
    const readingColor = mix(ground, ink, INK_ALPHA);
    const timeColor = mix(
      ground,
      ink,
      isLight ? MUTED_LIGHT_ALPHA : MUTED_DARK_ALPHA,
    );
    parts.push(
      `<path d="${line.path(HALF, reading.display, initials)}" fill="${toHex(readingColor)}"/>`,
      `<path d="${centredText(time, clock, HALF, timeY)}" fill="${toHex(timeColor)}"/>`,
    );
    if (withRing) {
      parts.push(ring(0, sweep, isDay ? "#000" : "#fff", alpha(RING_ALPHA)));
    }
  }

  const svg = unclipped
    ? `<g>${parts.join("")}</g>`
    : `<g><clipPath id="${id}-screen"><circle cx="${HALF}" cy="${HALF}" r="${HALF}"/></clipPath>` +
      `<g clip-path="url(#${id}-screen)">${parts.join("")}</g></g>`;
  return { svg, sky, reading, clock, clouds };
}

/** PhaseRing.mc: the ring from `from` to `to` degrees, clockwise from six
    o'clock, a fortieth of the screen thick with its outer edge on the
    screen's. */
function ring(from: number, to: number, color: string, opacity: number) {
  const thickness = Math.max(4, Math.trunc(SCREEN / 40));
  const radius = HALF - Math.trunc((thickness + 1) / 2);
  const stroke = `fill="none" stroke="${color}" stroke-opacity="${opacity}" stroke-width="${thickness}"`;
  const length = to - from;
  if (length >= 360) {
    return `<circle cx="${HALF}" cy="${HALF}" r="${radius}" ${stroke}/>`;
  }
  if (length < 0.5) return "";
  const at = (degrees: number) => {
    const r = (degrees * Math.PI) / 180;
    return `${+(HALF - radius * Math.sin(r)).toFixed(3)} ${+(HALF + radius * Math.cos(r)).toFixed(3)}`;
  };
  return `<path d="M${at(from)}A${radius} ${radius} 0 ${length > 180 ? 1 : 0} 1 ${at(to)}" ${stroke}/>`;
}
