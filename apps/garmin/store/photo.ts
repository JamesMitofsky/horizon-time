/**
 * The face set into a photograph of a watch, as a smart object sits in a
 * mockup: three separate pieces of work, each checked on its own.
 *
 * 1. The matte: exactly where the screen shows. The display's outline is
 *    an ellipse fitted to its edge in the photo (a round screen seen at an
 *    angle), less anything in front of it, a sleeve or a thumb, traced as
 *    polygons and feathered as soft as their edges are in the photo.
 * 2. The placement: the face warped onto that ellipse, its twelve o'clock
 *    turned the way the photo's own screen points (read from what it
 *    shows). The face is rendered unclipped, its sky running past its
 *    circle, so the matte alone decides its edge.
 * 3. The grade: the face's colours mapped onto how this camera saw this
 *    screen, its black and its white measured from the photo's own screen,
 *    which carries the photo's white balance, exposure and the screen's
 *    brightness in it; then its saturation and contrast, softened to the
 *    photo's focus, with grain, and for a lit screen in the dark, its glow.
 */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { SCREEN, type Face } from "./face.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const sharp = createRequire(here("../../web/package.json"))("sharp");

export type Point = [number, number];
export type Rgb = [number, number, number];

/** An ellipse in the photo: its centre, its radius along `tilt` degrees
    (clockwise from the photo's x axis) and across it. */
export interface Ellipse {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  tilt: number;
}

/** Where the screen is in a photo, and what's in front of it. */
export interface Screen {
  /** The display's edge. */
  ellipse: Ellipse;
  /** Which way the watch's twelve o'clock points, in degrees clockwise from
      the photo's up. */
  turn: number;
  /** Shapes in front of the screen, kept from the photo. */
  occluders?: Point[][];
  /** How soft the occluders' edges are, in pixels. */
  feather?: number;
}

/** How the screen looks in the photo. */
export interface Grade {
  /** What the screen's black and its white come out as in the photo. */
  black: Rgb;
  white: Rgb;
  /** Applied to the face's tones before they're mapped: above 1 deepens
      the mid-tones. */
  gamma?: number;
  /** The face's saturation, 0–1 of its own. */
  saturation?: number;
  /** Blur, in photo pixels, to the photo's focus at the screen. */
  softness?: number;
  /** Grain's strength, in steps of 255. */
  grain?: number;
  /** A lit screen's glow into the dark around it: its strength and its
      reach in pixels. */
  glow?: number;
  glowRadius?: number;
  /** The photo's own screen's glow, taken out of the dark round it before
      the face goes in, so a bright screen's bloom doesn't ring a darker
      face: its strength and its reach in pixels. */
  unglow?: number;
  unglowRadius?: number;
}

const rad = (degrees: number) => (degrees * Math.PI) / 180;

/** The point of `e` at parameter `theta`. */
function onEllipse(e: Ellipse, theta: number): Point {
  const t = rad(e.tilt);
  const x = e.rx * Math.cos(theta);
  const y = e.ry * Math.sin(theta);
  return [
    e.cx + x * Math.cos(t) - y * Math.sin(t),
    e.cy + x * Math.sin(t) + y * Math.cos(t),
  ];
}

/** The ellipse's parameter pointing `turn` degrees clockwise of up. */
function thetaToward(e: Ellipse, turn: number) {
  const dx = Math.sin(rad(turn));
  const dy = -Math.cos(rad(turn));
  const t = rad(-e.tilt);
  const ux = dx * Math.cos(t) - dy * Math.sin(t);
  const uy = dx * Math.sin(t) + dy * Math.cos(t);
  return Math.atan2(uy / e.ry, ux / e.rx);
}

/** How far (x, y) is from the ellipse's centre, 1 on its edge. */
function ellipseRadius(e: Ellipse, x: number, y: number) {
  const t = rad(-e.tilt);
  const dx = x - e.cx;
  const dy = y - e.cy;
  const u = dx * Math.cos(t) - dy * Math.sin(t);
  const v = dx * Math.sin(t) + dy * Math.cos(t);
  return Math.hypot(u / e.rx, v / e.ry);
}

/** The homography taking `from[i]` to `to[i]`, row-major, h33 = 1. */
function homography(from: Point[], to: Point[]) {
  const a: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = from[i];
    const [u, v] = to[i];
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  for (let col = 0; col < 8; col++) {
    let pivot = col;
    for (let row = col + 1; row < 8; row++) {
      if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
    }
    [a[col], a[pivot]] = [a[pivot], a[col]];
    [b[col], b[pivot]] = [b[pivot], b[col]];
    for (let row = 0; row < 8; row++) {
      if (row === col) continue;
      const f = a[row][col] / a[col][col];
      for (let k = col; k < 8; k++) a[row][k] -= f * a[col][k];
      b[row] -= f * b[col];
    }
  }
  return [...b.map((v, i) => v / a[i][i]), 1];
}

const apply = (h: number[], [x, y]: Point): Point => {
  const w = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
};

/** A screen moved into a crop of its photo scaled by `scale`. */
export function cropScreen(
  screen: Screen,
  crop: { x: number; y: number },
  scale: number,
): Screen {
  const move = ([x, y]: Point): Point => [
    (x - crop.x) * scale,
    (y - crop.y) * scale,
  ];
  const [cx, cy] = move([screen.ellipse.cx, screen.ellipse.cy]);
  return {
    ...screen,
    ellipse: {
      ...screen.ellipse,
      cx,
      cy,
      rx: screen.ellipse.rx * scale,
      ry: screen.ellipse.ry * scale,
    },
    occluders: screen.occluders?.map((shape) => shape.map(move)),
    feather: (screen.feather ?? 0.8) * scale,
  };
}

/** A grade scaled for a photo shown `scale` times its size. */
export const scaleGrade = (grade: Grade, scale: number): Grade => ({
  ...grade,
  softness: (grade.softness ?? 0.8) * scale,
  glowRadius: grade.glowRadius && grade.glowRadius * scale,
  unglowRadius: grade.unglowRadius && grade.unglowRadius * scale,
});

/** A small seeded generator, so the grain is the same on every run. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

type Raw = { data: Buffer; width: number; height: number; channels: number };

async function blurred(raw: Raw, sigma: number): Promise<Buffer> {
  if (sigma < 0.3) return raw.data;
  return sharp(raw.data, {
    raw: { width: raw.width, height: raw.height, channels: raw.channels },
  })
    .blur(sigma)
    .raw()
    .toBuffer();
}

/**
 * The photo (a file or an image buffer) with `face`, drawn unclipped, on
 * its `screen`, graded by `grade`: a sharp image at the photo's size.
 * With `debug`, the matte is shown in magenta over the photo instead.
 */
export async function intoPhoto(
  photo: string | Buffer,
  screen: Screen,
  face: Face,
  grade: Grade,
  debug = false,
) {
  const base = await sharp(photo)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = base.info;
  const e = screen.ellipse;

  // The box worked in: the ellipse and as far as its glow reaches.
  const reach =
    Math.max(e.rx, e.ry) +
    Math.max(grade.glowRadius ?? 0, grade.unglowRadius ?? 0) * 3 +
    4;
  const x0 = Math.max(0, Math.floor(e.cx - reach));
  const y0 = Math.max(0, Math.floor(e.cy - reach));
  const x1 = Math.min(width, Math.ceil(e.cx + reach));
  const y1 = Math.min(height, Math.ceil(e.cy + reach));
  const w = x1 - x0;
  const h = y1 - y0;

  // 1. The matte: the ellipse, supersampled 4×4 a pixel, less the
  //    occluders, drawn and feathered.
  const matte = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let inside = 0;
      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          const r = ellipseRadius(
            e,
            x0 + x + (sx + 0.5) / 4,
            y0 + y + (sy + 0.5) / 4,
          );
          if (r <= 1) inside++;
        }
      }
      matte[y * w + x] = inside / 16;
    }
  }
  if (screen.occluders?.length) {
    const shapes = screen.occluders
      .map(
        (shape) =>
          `<polygon points="${shape.map(([x, y]) => `${x - x0},${y - y0}`).join(" ")}" fill="#fff"/>`,
      )
      .join("");
    const front: Buffer = await sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#000"/>${shapes}</svg>`,
      ),
    )
      .blur(Math.max(0.3, screen.feather ?? 0.8))
      .greyscale()
      .raw()
      .toBuffer();
    for (let i = 0; i < w * h; i++) matte[i] *= 1 - front[i] / 255;
  }

  const out = Buffer.from(base.data);
  if (debug) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const m = matte[y * w + x] * 0.6;
        const p = ((y0 + y) * width + x0 + x) * 3;
        out[p] = Math.round(out[p] * (1 - m) + 255 * m);
        out[p + 1] = Math.round(out[p + 1] * (1 - m));
        out[p + 2] = Math.round(out[p + 2] * (1 - m) + 255 * m);
      }
    }
    return sharp(out, { raw: { width, height, channels: 3 } });
  }

  // 2. The placement: the face's square onto the ellipse, its twelve,
  //    three, six and nine o'clock at the ellipse's points that way.
  const t12 = thetaToward(e, screen.turn);
  const rim = [0, 1, 2, 3].map((k) => onEllipse(e, t12 + (k * Math.PI) / 2));
  const square: Point[] = [
    [SCREEN / 2, 0],
    [SCREEN, SCREEN / 2],
    [SCREEN / 2, SCREEN],
    [0, SCREEN / 2],
  ];
  const toFace = homography(rim, square);
  const across = 2 * Math.max(e.rx, e.ry);
  const size = Math.ceil(Math.max(SCREEN, across * 3));
  const scale = size / SCREEN;
  const faceRaw: Buffer = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${SCREEN} ${SCREEN}">${face.svg}</svg>`,
    ),
  )
    .flatten({ background: "#000" })
    .raw()
    .toBuffer();
  const sample = (fx: number, fy: number, c: number) => {
    const sx = Math.min(size - 1.001, Math.max(0, fx * scale - 0.5));
    const sy = Math.min(size - 1.001, Math.max(0, fy * scale - 0.5));
    const ix = Math.floor(sx);
    const iy = Math.floor(sy);
    const tx = sx - ix;
    const ty = sy - iy;
    const at = (px: number, py: number) => faceRaw[(py * size + px) * 3 + c];
    return (
      at(ix, iy) * (1 - tx) * (1 - ty) +
      at(ix + 1, iy) * tx * (1 - ty) +
      at(ix, iy + 1) * (1 - tx) * ty +
      at(ix + 1, iy + 1) * tx * ty
    );
  };

  // 3. The grade, onto the warped face.
  const black = grade.black;
  const white = grade.white;
  const gamma = grade.gamma ?? 1;
  const saturation = grade.saturation ?? 1;
  const layer = Buffer.alloc(w * h * 3);
  const offsets = [
    [0.25, 0.25],
    [0.75, 0.25],
    [0.25, 0.75],
    [0.75, 0.75],
  ];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const rgb = [0, 0, 0];
      for (const [ox, oy] of offsets) {
        const [fx, fy] = apply(toFace, [x0 + x + ox, y0 + y + oy]);
        for (let c = 0; c < 3; c++) rgb[c] += sample(fx, fy, c) / 4;
      }
      const v = rgb.map((c) => c / 255);
      const luma = 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
      const o = (y * w + x) * 3;
      for (let c = 0; c < 3; c++) {
        const s = Math.max(0, luma + (v[c] - luma) * saturation);
        const t = Math.pow(Math.min(1, s), gamma);
        layer[o + c] = Math.round(black[c] + (white[c] - black[c]) * t);
      }
    }
  }
  const raw = { data: layer, width: w, height: h, channels: 3 };
  const soft = await blurred(raw, grade.softness ?? 0.8);

  // The glow: the lit screen, within its matte, spread into the dark.
  let glow: Buffer | null = null;
  if (grade.glow && grade.glowRadius) {
    const lit = Buffer.alloc(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      for (let c = 0; c < 3; c++) {
        lit[i * 3 + c] = Math.round(soft[i * 3 + c] * matte[i]);
      }
    }
    glow = await blurred({ ...raw, data: lit }, grade.glowRadius);
  }

  // The photo's own screen's bloom, out of the dark round it.
  if (grade.unglow && grade.unglowRadius) {
    const old = Buffer.alloc(w * h * 3);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const p = ((y0 + y) * width + x0 + x) * 3;
        for (let c = 0; c < 3; c++) {
          old[i * 3 + c] = Math.round(out[p + c] * matte[i]);
        }
      }
    }
    const bloom = await blurred({ ...raw, data: old }, grade.unglowRadius);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const p = ((y0 + y) * width + x0 + x) * 3;
        for (let c = 0; c < 3; c++) {
          const v = out[p + c] - bloom[i * 3 + c] * grade.unglow;
          out[p + c] = Math.max(Math.min(out[p + c], black[c]), Math.round(v));
        }
      }
    }
  }

  const noise = random(0x6a7e);
  const grain = grade.grain ?? 3;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const m = matte[i];
      const p = ((y0 + y) * width + x0 + x) * 3;
      const n = (noise() + noise() - 1) * grain;
      for (let c = 0; c < 3; c++) {
        let value = out[p + c] * (1 - m) + (soft[i * 3 + c] + n) * m;
        if (glow) {
          const g = (glow[i * 3 + c] * grade.glow!) / 255;
          value = 255 - (255 - value) * (1 - g);
        }
        out[p + c] = Math.max(0, Math.min(255, Math.round(value)));
      }
    }
  }
  return sharp(out, { raw: { width, height, channels: 3 } });
}
