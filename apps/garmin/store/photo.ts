/**
 * The face set into a photograph of a watch, as a smart object sits in a
 * mockup: three separate pieces of work, each checked on its own.
 *
 * 1. The matte: exactly where the screen shows. The display's outline is
 *    an ellipse fitted to its edge in the photo (a round screen seen at an
 *    angle), less anything in front of it, a sleeve or a thumb, traced as
 *    polygons and feathered as soft as their edges are in the photo.
 * 2. The placement: the face warped onto that ellipse, turned so its
 *    horizontal runs along the photo's own screen's text, which is what
 *    the eye checks it against. (On a tilted lens, where twelve o'clock
 *    points doesn't settle where a horizontal goes: the warp shears.) The
 *    face is rendered unclipped, its sky running past its circle, so the
 *    matte alone decides its edge.
 * 3. The grade: the face's colours mapped onto how this camera saw this
 *    screen, its black and its white measured from the photo's own screen,
 *    which carries the photo's white balance, exposure and the screen's
 *    brightness in it; then its saturation and contrast, softened to the
 *    photo's focus, and for a lit screen in the dark, its glow.
 *
 * Then, so the face is made of the same stuff as the photo round it: the
 * photo's own grain, measured from the watch and skin round the screen and
 * matched in strength, size and colour, a faint sheen across the glass,
 * and the photo's JPEG compression, by passing the screen through it.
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
  /** How far the watch is turned, in degrees clockwise: the angle of its
      own screen's text, from the photo's horizontal. */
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
  /** Grain, as a multiple of the photo's own, measured round the screen. */
  grain?: number;
  /** A soft highlight across the glass from its top-left, 0–1. */
  sheen?: number;
  /** The scene reflected in the glass, laid on in the face's plane so it
      follows the screen's perspective. */
  glare?: Glare;
  /** The grain's size, in pixels: how far its speckles run together. */
  grainSize?: number;
  /** How much of the screen's radius, at its edge, fades into its black,
      for the unlit margin round a real display. */
  margin?: number;
  /** The JPEG quality the screen is passed through, to compress it as the
      photo was; none if left out. */
  jpeg?: number;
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

/** A reflection in the screen's glass: the scene's brightest light, its
    colour, the side it comes from and how far across it reaches, and a
    narrower streak of it. */
export interface Glare {
  color: Rgb;
  /** Degrees clockwise from the face's twelve o'clock. */
  from: number;
  /** The broad reflection's strength at the glass's edge on that side,
      0–1, and how far across it fades, 0–1 of the screen's width. */
  strength: number;
  reach: number;
  /** A streak across the glass, square to the light: its strength, where
      it crosses (−1 at the far edge, 1 at the near), and its width. */
  streak?: number;
  streakAt?: number;
  streakWidth?: number;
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

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The photo's noise in each channel, in steps of 255: measured in a band
    round the screen, 1.2 to 1.6 times its size, as the spread of what a
    light blur takes out, from the median of its absolute size (so edges
    in the band count for little). */
export async function photoNoise(
  data: Buffer,
  width: number,
  height: number,
  e: Ellipse,
): Promise<Rgb> {
  const smooth: Buffer = await sharp(data, {
    raw: { width, height, channels: 3 },
  })
    .blur(1.2)
    .raw()
    .toBuffer();
  const diffs: number[][] = [[], [], []];
  const reach = Math.max(e.rx, e.ry) * 1.6;
  for (
    let y = Math.max(0, Math.floor(e.cy - reach));
    y < Math.min(height, e.cy + reach);
    y++
  ) {
    for (
      let x = Math.max(0, Math.floor(e.cx - reach));
      x < Math.min(width, e.cx + reach);
      x++
    ) {
      const r = ellipseRadius(e, x, y);
      if (r < 1.2 || r > 1.6) continue;
      const p = (y * width + x) * 3;
      for (let c = 0; c < 3; c++)
        diffs[c].push(Math.abs(data[p + c] - smooth[p + c]));
    }
  }
  return diffs.map((d) => {
    d.sort((a, b) => a - b);
    return 1.4826 * (d[d.length >> 1] ?? 0);
  }) as Rgb;
}

/** Unit grain for a w×h box, per channel: mostly shared between the
    channels, as a sensor's is, a little apart, softened to `size` pixels
    and scaled back to a spread of 1. */
export async function grainField(w: number, h: number, size: number) {
  const next = random(0x6a7e);
  const gauss = () => {
    const u = Math.max(1e-9, next());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
  };
  const raw = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const shared = gauss();
    for (let c = 0; c < 3; c++) raw[i * 3 + c] = shared * 0.85 + gauss() * 0.35;
  }
  // Softened through 8 bits, centred on 128 with room either side.
  const bytes = Buffer.alloc(w * h * 3);
  for (let i = 0; i < raw.length; i++) {
    bytes[i] = Math.max(0, Math.min(255, Math.round(128 + raw[i] * 40)));
  }
  const soft: Buffer = await sharp(bytes, {
    raw: { width: w, height: h, channels: 3 },
  })
    .blur(Math.max(0.3, size))
    .raw()
    .toBuffer();
  return [0, 1, 2].map((c) => {
    let sum = 0;
    let sq = 0;
    const n = w * h;
    for (let i = 0; i < n; i++) {
      const v = soft[i * 3 + c] - 128;
      sum += v;
      sq += v * v;
    }
    const mean = sum / n;
    const spread = Math.sqrt(sq / n - mean * mean) || 1;
    const field = new Float32Array(n);
    for (let i = 0; i < n; i++)
      field[i] = (soft[i * 3 + c] - 128 - mean) / spread;
    return field;
  });
}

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

/** The part of the photo worked in: the screen and as far as its glow
    reaches. */
export interface Box {
  x0: number;
  y0: number;
  w: number;
  h: number;
}

export function workBox(
  screen: Screen,
  grade: Grade,
  width: number,
  height: number,
): Box {
  const e = screen.ellipse;
  const reach =
    Math.max(e.rx, e.ry) +
    Math.max(grade.glowRadius ?? 0, grade.unglowRadius ?? 0) * 3 +
    4;
  const x0 = Math.max(0, Math.floor(e.cx - reach));
  const y0 = Math.max(0, Math.floor(e.cy - reach));
  const x1 = Math.min(width, Math.ceil(e.cx + reach));
  const y1 = Math.min(height, Math.ceil(e.cy + reach));
  return { x0, y0, w: x1 - x0, h: y1 - y0 };
}

/** The matte over `box`, 0–1 a pixel: the ellipse, supersampled 4×4 a
    pixel, less the occluders, drawn and feathered. */
export async function matteIn(screen: Screen, box: Box) {
  const { x0, y0, w, h } = box;
  const e = screen.ellipse;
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
  return matte;
}

/** The face's square (0–SCREEN each way) onto the screen's ellipse, its
    three o'clock along the screen's text and its twelve a quarter turn
    back round from it: the map each way, and where the square's corners
    land in the photo, top-left, top-right, bottom-right, bottom-left. */
export function placementOf(screen: Screen) {
  const e = screen.ellipse;
  const t12 = thetaToward(e, screen.turn + 90) - Math.PI / 2;
  const rim = [0, 1, 2, 3].map((k) => onEllipse(e, t12 + (k * Math.PI) / 2));
  const square: Point[] = [
    [SCREEN / 2, 0],
    [SCREEN, SCREEN / 2],
    [SCREEN / 2, SCREEN],
    [0, SCREEN / 2],
  ];
  const toFace = homography(rim, square);
  const toPhoto = homography(square, rim);
  const corners = (
    [
      [0, 0],
      [SCREEN, 0],
      [SCREEN, SCREEN],
      [0, SCREEN],
    ] as Point[]
  ).map((p) => apply(toPhoto, p));
  return { toFace, toPhoto, corners };
}

/** `face`, drawn unclipped, warped onto the screen over `box`: RGB, each
    pixel sampled at four points from a render three times its size. */
export async function warpFace(face: Face, screen: Screen, box: Box) {
  const { x0, y0, w, h } = box;
  const e = screen.ellipse;
  const { toFace } = placementOf(screen);
  const size = Math.ceil(Math.max(SCREEN, 2 * Math.max(e.rx, e.ry) * 3));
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
  const out = Buffer.alloc(w * h * 3);
  const offsets = [
    [0.25, 0.25],
    [0.75, 0.25],
    [0.25, 0.75],
    [0.75, 0.75],
  ];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 3;
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (const [ox, oy] of offsets) {
          const [fx, fy] = apply(toFace, [x0 + x + ox, y0 + y + oy]);
          sum += sample(fx, fy, c);
        }
        out[o + c] = Math.round(sum / 4);
      }
    }
  }
  return out;
}

/** The grade's saturation, contrast and black and white points, on RGB. */
export function gradeRgb(rgb: Buffer, grade: Grade) {
  const out = Buffer.alloc(rgb.length);
  const gamma = grade.gamma ?? 1;
  const saturation = grade.saturation ?? 1;
  for (let i = 0; i < rgb.length; i += 3) {
    const v = [rgb[i] / 255, rgb[i + 1] / 255, rgb[i + 2] / 255];
    const luma = 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
    for (let c = 0; c < 3; c++) {
      const s = Math.max(0, luma + (v[c] - luma) * saturation);
      const t = Math.pow(Math.min(1, s), gamma);
      out[i + c] = Math.round(
        grade.black[c] + (grade.white[c] - grade.black[c]) * t,
      );
    }
  }
  return out;
}

/** The light on the glass at a point of the face: the sheen, the glare's
    reflection (0–1, of its colour), and how much of the face shows there
    before the edge fade takes it to black. */
export function glassAt(grade: Grade, fx: number, fy: number) {
  const along = (fx + fy) / (2 * SCREEN);
  const shine = (grade.sheen ?? 0) * 255 * (1 - smoothstep(0.1, 0.6, along));
  const edge = Math.hypot(fx - SCREEN / 2, fy - SCREEN / 2) / (SCREEN / 2);
  const lift = 1 - smoothstep(1 - (grade.margin ?? 0), 1, edge);
  let reflect = 0;
  const glare = grade.glare;
  if (glare) {
    const tx = Math.sin(rad(glare.from));
    const ty = -Math.cos(rad(glare.from));
    const t = ((fx - SCREEN / 2) * tx + (fy - SCREEN / 2) * ty) / (SCREEN / 2);
    reflect =
      glare.strength * smoothstep(1 - 2 * glare.reach, 1, t) +
      (glare.streak ?? 0) *
        Math.exp(
          -(
            ((t - (glare.streakAt ?? 0.35)) / (glare.streakWidth ?? 0.08)) **
            2
          ),
        );
  }
  return { shine, reflect, lift };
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
  const box = workBox(screen, grade, width, height);
  const { x0, y0, w, h } = box;

  // 1. The matte.
  const matte = await matteIn(screen, box);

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

  // 2. The placement, and 3. the grade, onto the warped face.
  const { toFace } = placementOf(screen);
  const black = grade.black;
  const layer = gradeRgb(await warpFace(face, screen, box), grade);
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

  // The photo's grain: its noise round the screen, the spread of what a
  // light blur takes out of it, robustly (by the median, so the bezel's
  // edges don't count), in each channel.
  const sigma = await photoNoise(base.data, width, height, screen.ellipse);
  const grainScale = grade.grain ?? 1;
  const noise = await grainField(w, h, grade.grainSize ?? 0.55);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const m = matte[i];
      const p = ((y0 + y) * width + x0 + x) * 3;
      let shine = 0;
      let lift = 1;
      let reflect = 0;
      if (m > 0) {
        const [fx, fy] = apply(toFace, [x0 + x + 0.5, y0 + y + 0.5]);
        ({ shine, lift, reflect } = glassAt(grade, fx, fy));
      }
      for (let c = 0; c < 3; c++) {
        const lit = black[c] + (soft[i * 3 + c] - black[c]) * lift;
        let shone = lit + shine * (1 - lit / 255);
        if (reflect > 0) {
          const g = Math.min(1, reflect) * (grade.glare!.color[c] / 255);
          shone = 255 - (255 - shone) * (1 - g);
        }
        const grained = shone + noise[c][i] * sigma[c] * grainScale;
        let value = out[p + c] * (1 - m) + grained * m;
        if (glow) {
          const g = (glow[i * 3 + c] * grade.glow!) / 255;
          value = 255 - (255 - value) * (1 - g);
        }
        out[p + c] = Math.max(0, Math.min(255, Math.round(value)));
      }
    }
  }

  // The photo's compression: the screen passed through JPEG, kept within
  // the matte, so the face's edges ring and block as the photo's do. The
  // region starts and ends on the photo's own 16-pixel blocks (4:2:0's
  // macroblocks, from the image's corner), so its blocks fall where the
  // photo's did.
  if (grade.jpeg) {
    const gx0 = Math.floor(x0 / 16) * 16;
    const gy0 = Math.floor(y0 / 16) * 16;
    const gw = Math.min(width, Math.ceil((x0 + w) / 16) * 16) - gx0;
    const gh = Math.min(height, Math.ceil((y0 + h) / 16) * 16) - gy0;
    const region = Buffer.alloc(gw * gh * 3);
    for (let y = 0; y < gh; y++) {
      out.copy(
        region,
        y * gw * 3,
        ((gy0 + y) * width + gx0) * 3,
        ((gy0 + y) * width + gx0 + gw) * 3,
      );
    }
    const squashed: Buffer = await sharp(
      await sharp(region, { raw: { width: gw, height: gh, channels: 3 } })
        .jpeg({ quality: grade.jpeg, chromaSubsampling: "4:2:0" })
        .toBuffer(),
    )
      .raw()
      .toBuffer();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const m = Math.min(1, matte[y * w + x] * 1.5);
        if (m <= 0) continue;
        const p = ((y0 + y) * width + x0 + x) * 3;
        const q = ((y0 + y - gy0) * gw + x0 + x - gx0) * 3;
        for (let c = 0; c < 3; c++) {
          out[p + c] = Math.round(out[p + c] * (1 - m) + squashed[q + c] * m);
        }
      }
    }
  }
  return sharp(out, { raw: { width, height, channels: 3 } });
}
