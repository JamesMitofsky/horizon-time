/**
 * The face set into a photograph of a watch: its screen rendered by
 * face.ts, warped onto the photo's screen in perspective, and finished to
 * sit in the photo rather than on it.
 *
 * A round screen seen at an angle is an ellipse; four points on its rim,
 * where the screen's twelve, three, six and nine o'clock fall in the photo,
 * fix the plane's perspective (a homography), and the face is warped
 * through it, sampled bilinearly from a render several times the size it
 * lands at. Then, so it reads as lit glass in that photo rather than a
 * sticker:
 *
 * - its edge is softened by about a pixel of the photo, as the lens edge is;
 * - it's blurred to the photo's own sharpness, `softness` pixels;
 * - the photo's own glare, its broad highlights over the screen (the
 *   part brighter than `glareFloor` once blurred by `glareBlur` of the
 *   screen's width, which smears away whatever the photo's own screen was
 *   showing and keeps the reflections, which are broad), is laid back over
 *   the face in screen blend, at `glare`, so a reflection in the glass
 *   stays in the glass;
 * - grain matching the photo's, `grain`, is added over it.
 */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { SCREEN, type Face } from "./face.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const sharp = createRequire(here("../../web/package.json"))("sharp");

type Point = [number, number];

/** Where the screen's twelve, three, six and nine o'clock are in the photo:
    the screen's own edge, inside any black border around it. */
export interface Rim {
  top: Point;
  right: Point;
  bottom: Point;
  left: Point;
}

export interface Finish {
  /** Gaussian blur, in photo pixels, to match the photo's focus. */
  softness?: number;
  /** How much of the photo's glare over the screen is kept, 0–1. */
  glare?: number;
  /** The brightness, 0–255, below which the photo's screen counts as dark
      glass rather than glare. */
  glareFloor?: number;
  /** How far the photo's screen is blurred before its glare is read, as a
      fraction of the screen's width. */
  glareBlur?: number;
  /** Grain's strength, in 0–255 steps. */
  grain?: number;
  /** The face's brightness, 0–1: a lit screen photographed in daylight
      reads a little dimmer than the sky around it. */
  brightness?: number;
  /** A soft highlight across the glass from its top-left, 0–1, laid on in
      the face's own plane, so it follows the screen's perspective. */
  sheen?: number;
  /** How much the screen darkens toward its edge, where the lens meets the
      bezel, 0–1. */
  vignette?: number;
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** An ellipse fitted to a photo's screen, as its rim's four points: its
    centre, its radii along and across `tilt` degrees, and `turn`, how far
    clockwise of the ellipse's own up the watch's twelve o'clock points. */
export function ellipseRim(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  tilt = 0,
  turn = 0,
): Rim {
  const t = (tilt * Math.PI) / 180;
  const at = (degrees: number): Point => {
    // Clockwise from the ellipse's up, in the ellipse's own frame.
    const a = ((degrees + turn - 90) * Math.PI) / 180;
    const x = rx * Math.cos(a);
    const y = ry * Math.sin(a);
    return [
      cx + x * Math.cos(t) - y * Math.sin(t),
      cy + x * Math.sin(t) + y * Math.cos(t),
    ];
  };
  return { top: at(0), right: at(90), bottom: at(180), left: at(270) };
}

/** The homography taking `from[i]` to `to[i]`, as a row-major 3×3 with
    h33 = 1. */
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
  // Gaussian elimination with partial pivoting.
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

/** Renders a face's SVG group, the screen's size, at `size` pixels across,
    as raw RGBA, transparent outside the round screen. */
async function rasterFace(face: Face, size: number) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${SCREEN} ${SCREEN}">${face.svg}</svg>`;
  return sharp(Buffer.from(svg))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true }) as Promise<{
    data: Buffer;
    info: { width: number; height: number; channels: number };
  }>;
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

/**
 * The photo at `photo` with `face` on its screen, as a sharp image (PNG
 * buffer), at the photo's size, or cropped to `crop` first.
 */
export async function onPhoto(
  photo: string | Buffer,
  rim: Rim,
  face: Face,
  {
    softness = 0.6,
    glare = 0.8,
    glareFloor = 70,
    glareBlur = 0.04,
    grain = 3,
    brightness = 1,
    sheen = 0.12,
    vignette = 0.25,
  }: Finish = {},
) {
  const base = await sharp(photo)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = base.info;
  const photoData: Buffer = base.data;

  // The face's square, 0–SCREEN, to the photo, by its rim's four points.
  const square: Point[] = [
    [SCREEN / 2, 0],
    [SCREEN, SCREEN / 2],
    [SCREEN / 2, SCREEN],
    [0, SCREEN / 2],
  ];
  const corners = [rim.top, rim.right, rim.bottom, rim.left];
  const toPhoto = homography(square, corners);
  const toFace = homography(corners, square);

  // Rendered at least twice the size it lands at, for clean sampling.
  const across = Math.max(
    Math.hypot(rim.right[0] - rim.left[0], rim.right[1] - rim.left[1]),
    Math.hypot(rim.bottom[0] - rim.top[0], rim.bottom[1] - rim.top[1]),
  );
  const size = Math.ceil(Math.max(SCREEN, across * 2.5));
  const { data: faceData } = await rasterFace(face, size);
  const scale = size / SCREEN;

  // The screen's bounds in the photo, from its rim traced round.
  const rimPoints = Array.from({ length: 72 }, (_, i) => {
    const t = (i / 72) * 2 * Math.PI;
    return apply(toPhoto, [
      SCREEN / 2 + (SCREEN / 2) * Math.cos(t),
      SCREEN / 2 + (SCREEN / 2) * Math.sin(t),
    ]);
  });
  const x0 = Math.max(
    0,
    Math.floor(Math.min(...rimPoints.map((p) => p[0]))) - 2,
  );
  const x1 = Math.min(
    width - 1,
    Math.ceil(Math.max(...rimPoints.map((p) => p[0]))) + 2,
  );
  const y0 = Math.max(
    0,
    Math.floor(Math.min(...rimPoints.map((p) => p[1]))) - 2,
  );
  const y1 = Math.min(
    height - 1,
    Math.ceil(Math.max(...rimPoints.map((p) => p[1]))) + 2,
  );
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;

  // The face over that box, warped, as RGBA, its edge antialiased by
  // sampling each photo pixel at four points.
  const layer = Buffer.alloc(w * h * 4);
  const sample = (fx: number, fy: number, out: number[]) => {
    const sx = fx * scale - 0.5;
    const sy = fy * scale - 0.5;
    const ix = Math.floor(sx);
    const iy = Math.floor(sy);
    const tx = sx - ix;
    const ty = sy - iy;
    for (let c = 0; c < 4; c++) out[c] = 0;
    for (const [dx, dy, wgt] of [
      [0, 0, (1 - tx) * (1 - ty)],
      [1, 0, tx * (1 - ty)],
      [0, 1, (1 - tx) * ty],
      [1, 1, tx * ty],
    ] as const) {
      const px = Math.min(size - 1, Math.max(0, ix + dx));
      const py = Math.min(size - 1, Math.max(0, iy + dy));
      const o = (py * size + px) * 4;
      const a = (faceData[o + 3] / 255) * wgt;
      out[0] += faceData[o] * a;
      out[1] += faceData[o + 1] * a;
      out[2] += faceData[o + 2] * a;
      out[3] += a;
    }
  };
  const acc = [0, 0, 0, 0];
  const one = [0, 0, 0, 0];
  const offsets = [
    [0.25, 0.25],
    [0.75, 0.25],
    [0.25, 0.75],
    [0.75, 0.75],
  ];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      acc.fill(0);
      for (const [ox, oy] of offsets) {
        const [fx, fy] = apply(toFace, [x0 + x + ox, y0 + y + oy]);
        // Inside the screen's circle, with its edge kept round.
        const r = Math.hypot(fx - SCREEN / 2, fy - SCREEN / 2);
        if (r > SCREEN / 2) continue;
        sample(fx, fy, one);
        for (let c = 0; c < 4; c++) acc[c] += one[c];
      }
      const o = (y * w + x) * 4;
      const alpha = acc[3] / 4;
      if (alpha <= 0) continue;
      layer[o] = Math.round((acc[0] / acc[3]) * brightness);
      layer[o + 1] = Math.round((acc[1] / acc[3]) * brightness);
      layer[o + 2] = Math.round((acc[2] / acc[3]) * brightness);
      layer[o + 3] = Math.round(alpha * 255);
    }
  }

  // Softened to the photo's focus.
  let warped: Buffer = layer;
  if (softness > 0.3) {
    warped = await sharp(layer, { raw: { width: w, height: h, channels: 4 } })
      .blur(softness)
      .raw()
      .toBuffer();
  }

  // The photo's screen, blurred, for its glare.
  const haze: Buffer = await sharp(photoData, {
    raw: { width, height, channels: 3 },
  })
    .extract({ left: x0, top: y0, width: w, height: h })
    .blur(Math.max(0.3, across * glareBlur))
    .raw()
    .toBuffer();

  // Composited over the photo by hand, so the glare and grain can go on
  // top within the screen alone.
  const out = Buffer.from(photoData);
  const noise = random(0x6a7e);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const a = warped[o + 3] / 255;
      if (a <= 0) continue;
      const p = ((y0 + y) * width + (x0 + x)) * 3;
      const under = [out[p], out[p + 1], out[p + 2]];
      const q = (y * w + x) * 3;
      const glow = [haze[q], haze[q + 1], haze[q + 2]];
      // The photo's glare: how far its screen here is above dark glass.
      const luma = 0.299 * glow[0] + 0.587 * glow[1] + 0.114 * glow[2];
      const lift =
        Math.max(0, (luma - glareFloor) / (255 - glareFloor)) * glare;
      const n = (noise() - 0.5) * 2 * grain;
      // Where this pixel is on the face, for the sheen and the vignette.
      const [fx, fy] = apply(toFace, [x0 + x + 0.5, y0 + y + 0.5]);
      const edge = Math.hypot(fx - SCREEN / 2, fy - SCREEN / 2) / (SCREEN / 2);
      const dim = 1 - vignette * smoothstep(0.82, 1, edge);
      const shine =
        sheen * 255 * (1 - smoothstep(0.15, 0.62, (fx + fy) / (2 * SCREEN)));
      for (let c = 0; c < 3; c++) {
        const lit = warped[o + c] * dim + shine * (1 - warped[o + c] / 255);
        // Screen blend of the glare, in the glare's own colour.
        const glared = 255 - ((255 - lit) * (255 - glow[c] * lift)) / 255;
        const value = glared + n;
        out[p + c] = Math.max(
          0,
          Math.min(255, Math.round(under[c] * (1 - a) + value * a)),
        );
      }
    }
  }
  return sharp(out, { raw: { width, height, channels: 3 } });
}
