/**
 * The site's sky, drawn into any box: its ground and glow, the paper's
 * grain, the clouds where a still frame of the site would have them, and by
 * night the stars, covered where a cloud passes in front of them. Built
 * from the site's own `sky.ts`, so it is the sky the site, the widget and
 * the watch face all show for the same moment.
 */
import {
  CLOUDS,
  SPARKLE_PATH,
  STARS,
  cloudStart,
  glowGradient,
  glowPercents,
  skyAt,
  starCount,
  type Sky,
} from "../../web/src/lib/sky.ts";
import { getPosition } from "suncalc";
import cloud1 from "../../web/src/assets/sky/cloud-1.webp";
import cloud3 from "../../web/src/assets/sky/cloud-3.webp";
import paperNoise from "../../web/src/assets/sky/paper-noise.webp";
import { DATE, PLACE, cycleOn } from "./model.ts";

export { skyAt, type Sky };

const IMAGES = { "cloud-1": cloud1, "cloud-3": cloud3 } as const;

export interface SkyOptions {
  /** Where the text over the sky sits, which sets its scheme. */
  focus?: { x: number; y: number };
  /** Scale of the grain and the stars against the site, which draws them at
      CSS pixels: a box drawn in points at 3x wants the same. */
  grain?: number;
  /** Seconds the clouds have drifted on from the frame a still image of the
      site shows, for a moving sky. */
  drift?: number;
  /** Seconds into the stars' twinkle. */
  twinkle?: number;
  clouds?: boolean;
  /** The box's own size, for how many stars it holds. */
  width: number;
  height: number;
  /** The whole gallery's sky, when this box is one screenshot of it: its
      light computed point by point from every frame's sun (`SkyField`). */
  field?: SkyField;
}

/** One frame's sun, for the gallery's sky: its sky as the site paints it at
    that moment, where it's drawn, in pixels across the whole gallery (`x`)
    and down the frame (`y`), and how high it stands, in degrees. */
export interface FieldSun {
  sky: Sky;
  x: number;
  y: number;
  /** Its `x` within its own frame. */
  local: number;
  altitude: number;
}

/** The gallery's sky, and which frame of it this box shows: `offset`
    pixels across, `width` by `height`. The gallery is a day, `span`
    milliseconds from `start`, across `count` frames, as the sun's path
    draws it. */
export interface SkyField {
  suns: FieldSun[];
  offset: number;
  width: number;
  height: number;
  start: number;
  span: number;
  count: number;
}

/** How far into the frame a neighbour's colour reaches, for what's drawn
    over the sky rather than in it (the sun's path), as a fraction of its
    width. */
export const EDGE_REACH = 0.3;

/** The sun's own light round it, by its height: white-gold by day, warm
    at the crossings, a faint rose through twilight, and none once it's
    dark. Its colour and strength, as [altitude, r, g, b, alpha]. */
const BLOOM: [number, number, number, number, number][] = [
  [-10, 255, 160, 150, 0],
  [-5, 255, 170, 150, 0.25],
  [-0.8, 255, 196, 140, 0.6],
  [6, 255, 226, 175, 0.7],
  [18, 255, 250, 236, 0.75],
];

function bloomAt(altitude: number) {
  const i = Math.max(0, BLOOM.findIndex(([a]) => a > altitude) - 1);
  const a = BLOOM[i];
  const b = BLOOM[Math.min(i + 1, BLOOM.length - 1)];
  const t =
    b[0] === a[0]
      ? 0
      : Math.min(1, Math.max(0, (altitude - a[0]) / (b[0] - a[0])));
  const [r, g, bl, alpha] = [1, 2, 3, 4].map((j) => a[j] + (b[j] - a[j]) * t);
  return { rgb: [r, g, bl], alpha };
}

const rgbOf = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** The sky's colour with the sun at any height, read from the site's own
    sky (`skyAt`), whose glow is painted with the sun at its true height
    halfway out from it: sampled through the gallery's day, every minute,
    and kept by height. */
const BY_ELEVATION: { elevation: number; rgb: number[] }[] = (() => {
  const start = Date.UTC(DATE.year, DATE.month - 1, DATE.day);
  const rows: { elevation: number; rgb: number[] }[] = [];
  for (let t = start; t <= start + 24 * 3_600_000; t += 60_000) {
    const sky = skyAt(new Date(t), PLACE);
    const elevation = getPosition(
      new Date(t),
      PLACE.latitude,
      PLACE.longitude,
    ).altitude;
    rows.push({ elevation, rgb: rgbOf(sky.glow[(sky.glow.length - 1) / 2]) });
  }
  return rows.sort((a, b) => a.elevation - b.elevation);
})();

function skyColourAt(elevation: number) {
  const rows = BY_ELEVATION;
  if (elevation <= rows[0].elevation) return rows[0].rgb;
  if (elevation >= rows[rows.length - 1].elevation)
    return rows[rows.length - 1].rgb;
  let lo = 0;
  let hi = rows.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].elevation <= elevation) lo = mid;
    else hi = mid;
  }
  const t =
    (elevation - rows[lo].elevation) /
    (rows[hi].elevation - rows[lo].elevation || 1);
  return rows[lo].rgb.map((v, k) => v + (rows[hi].rgb[k] - v) * t);
}

/** A deeper blue the day sky goes toward overhead, where the site's sky
    holds one pale blue all day. */
const DEEP_DAY = [112, 164, 222];

/** How far the base sky's clock is moved, in hours, at its most: by day,
    higher in a frame it shows a moment further from noon, lower down one
    nearer it, and by night the dark reaches down from the top, by up to
    this much, and not at all at `ARCH_LEVEL`, as a fraction of the frame's
    height. So the colours follow the arch of the sun's path: a dome of day
    round noon with the warm band curving up over it into its corners. */
const ARCH_HOURS = 3.1;
const ARCH_LEVEL = 0.75;

/** The weights the base sky is averaged with, over moments `BLUR_STEP`
    apart either side: a bell curve about an hour and a quarter wide, since
    the light changes fastest where the sun is near the horizon, and a
    frame's width there would otherwise hold the whole of a dusk. */
const BLUR_STEP = 15 * 60_000;
const BLUR = (() => {
  const raw = Array.from({ length: 13 }, (_, i) =>
    Math.exp(-(((i - 6) / 3.2) ** 2)),
  );
  const sum = raw.reduce((a, b) => a + b, 0);
  return raw.map((v) => v / sum);
})();

/** The sun's height at any moment, from a table every five minutes, since
    the base sky asks for it at every point. */
const HEIGHT_STEP = 5 * 60_000;
const heights = new Map<number, number>();
function heightAt(moment: number) {
  const i = Math.floor(moment / HEIGHT_STEP);
  const at = (k: number) => {
    let v = heights.get(k);
    if (v === undefined) {
      v = getPosition(
        new Date(k * HEIGHT_STEP),
        PLACE.latitude,
        PLACE.longitude,
      ).altitude;
      heights.set(k, v);
    }
    return v;
  };
  const f = moment / HEIGHT_STEP - i;
  return at(i) + (at(i + 1) - at(i)) * f;
}

/** Solar noon at the gallery's place on its day. */
const NOON = (() => {
  const day = cycleOn(DATE);
  return (+day.sunrise + +day.sunset) / 2;
})();

/** The gallery's sky at a point, in pixels across the gallery and down the
    frame, as sRGB 0–255, and how much starlight shows there.

    Two layers. Under everything, the sky of the gallery's own clock: each
    point across the gallery is a moment of the day, as the sun's path has
    it, painted as the site paints the sky a little away from the sun. It
    changes only from left to right, smoothly, so frames meet without a
    seam. Over it, each frame's sun lights the sky round where it's drawn:
    its glow, in the site's colour for the sky beside a sun that high, and
    its own bloom. Both are worked out from the same point in the gallery,
    whichever frame is drawing it, so two frames agree where they meet. */
export function fieldAt(field: SkyField, gx: number, gy: number) {
  const { width: w, height: h } = field;
  const moment = field.start + (gx / (w * field.count)) * field.span;
  const elevation = heightAt(moment);
  // The clock moved by height in the frame: away from noon higher up.
  const phase = (2 * Math.PI * (moment - NOON)) / 86_400_000;
  // Most halfway between noon and each crossing, and none at noon, at the
  // crossings or at midnight, so the dome rounds over the day without
  // pulling night into the sunrise and sunset frames: by night the other
  // way round, the dark high up and the glow kept low.
  const bend = 2 * Math.sin(phase) * Math.abs(Math.cos(phase));
  const shifted =
    moment + bend * ARCH_HOURS * 3_600_000 * (ARCH_LEVEL - gy / h);
  let colour = [0, 0, 0];
  for (let i = 0; i < BLUR.length; i++) {
    const c = skyColourAt(
      heightAt(shifted + (i - (BLUR.length >> 1)) * BLUR_STEP) - 3,
    );
    for (let k = 0; k < 3; k++) colour[k] += c[k] * BLUR[i];
  }
  const seen = heightAt(shifted);
  // By day, deeper overhead, as a real sky is.
  const day = Math.min(1, Math.max(0, (seen - 6) / 12));
  const overhead = 0.5 - 0.35 * (gy / h);
  colour = colour.map((v, k) => v + (DEEP_DAY[k] - v) * day * overhead);
  const stars = Math.min(1, Math.max(0, (-seen - 6) / 10));

  for (const sun of field.suns) {
    const r = Math.hypot((gx - sun.x) / w, (gy - sun.y) / w);
    // The sky beside the sun: as the site paints it right round a sun,
    // a little higher than it stands, but never past the warm colours of
    // a sun at the horizon while it's low.
    const near = skyColourAt(
      Math.min(sun.altitude + 4, Math.max(sun.altitude, 1)),
    );
    const reach = 0.95;
    const glow =
      0.85 *
      Math.exp(-((r / reach) ** 2)) *
      Math.min(1, Math.max(0, (sun.altitude + 14) / 8));
    colour = colour.map((v, k) => v + (near[k] - v) * glow);
    // Then the sun's own light: a bright core and a wide, soft halo.
    const { rgb, alpha } = bloomAt(sun.altitude);
    if (alpha < 0.01) continue;
    const strength = Math.min(
      0.92,
      alpha * (0.7 * Math.exp(-r / 0.06) + 0.5 * Math.exp(-r / 0.45)),
    );
    colour = colour.map((v, k) => v + (rgb[k] - v) * strength);
  }
  return { colour, stars };
}

/** Whether text over an area of the frame reads better dark or light: the
    site's own turn, at the average light of the gallery's sky across the
    area (its left, top, right and bottom, in the frame's pixels), since a
    line of text crosses the light round a sun. */
export function fieldScheme(
  field: SkyField,
  area: { left: number; top: number; right: number; bottom: number },
): Sky["scheme"] {
  let sum = 0;
  let count = 0;
  for (let i = 0; i <= 6; i++)
    for (let j = 0; j <= 3; j++) {
      const x = area.left + ((area.right - area.left) * i) / 6;
      const y = area.top + ((area.bottom - area.top) * j) / 3;
      const { colour } = fieldAt(field, field.offset + x, y);
      const linear = colour.map((c) => {
        const v = c / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      sum += 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
      count++;
    }
  return sum / count >= Math.sqrt(0.05 * 1.05) - 0.05 ? "light" : "dark";
}

/** The frame of the gallery's sky this box shows, as an image: worked out
    every `step` pixels, since the light is smooth, and scaled up. */
function fieldImage(field: SkyField, step = 3) {
  const cols = Math.ceil(field.width / step) + 1;
  const rows = Math.ceil(field.height / step) + 1;
  const canvas = document.createElement("canvas");
  canvas.width = cols;
  canvas.height = rows;
  const context = canvas.getContext("2d")!;
  const image = context.createImageData(cols, rows);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const { colour } = fieldAt(field, field.offset + i * step, j * step);
      const o = (j * cols + i) * 4;
      image.data[o] = colour[0];
      image.data[o + 1] = colour[1];
      image.data[o + 2] = colour[2];
      image.data[o + 3] = 255;
    }
  context.putImageData(image, 0, 0);
  return {
    url: canvas.toDataURL("image/png"),
    size: `${cols * step}px ${rows * step}px`,
  };
}

export function skyFor(at: Date, focus = { x: 0.5, y: 0.5 }): Sky {
  return skyAt(at, PLACE, focus);
}

/** The sky as HTML, filling its positioned parent. */
export function skyHTML(sky: Sky, options: SkyOptions): string {
  const {
    width,
    height,
    grain = 1,
    drift = 0,
    twinkle = 0,
    clouds = true,
    field,
  } = options;
  const noise = `url(${paperNoise}) 0 0 / ${128 * grain}px ${128 * grain}px repeat`;
  const ground = field
    ? (() => {
        const image = fieldImage(field);
        return `background:${noise}, url(${image.url}) 0 0 / ${image.size} no-repeat, ${sky.color}`;
      })()
    : `background:${noise}, ${glowGradient(sky.glow, glowPercents(sky.glowCentre))}, ${sky.color}`;

  const drifted = (cloud: (typeof CLOUDS)[number]) => {
    const span = 145 - -45;
    const left = cloudStart(cloud) + (span * drift) / cloud.duration;
    return ((((left + 45) % span) + span) % span) - 45;
  };

  const cover = clouds
    ? CLOUDS.map(
        (cloud) =>
          `<img src="${IMAGES[cloud.image]}" style="position:absolute;left:${drifted(cloud)}%;top:${cloud.top}%;width:${cloud.width}%;filter:brightness(0)">`,
      ).join("")
    : "";
  // In the gallery's sky, each star shows as much as the sky where it is
  // lets it, so starlight fades across a seam as the colour does.
  const level = field
    ? (left: number, top: number) =>
        fieldAt(
          field,
          field.offset + (left / 100) * width,
          (top / 100) * height,
        ).stars
    : () => sky.stars;
  const stars = starsHTML(level, { width, height, grain, twinkle }, cover);

  const cloudLayer = clouds
    ? CLOUDS.map(
        (cloud) =>
          `<img src="${IMAGES[cloud.image]}" style="position:absolute;left:${drifted(cloud)}%;top:${cloud.top}%;width:${cloud.width}%;opacity:${cloud.opacity * sky.clouds}">`,
      ).join("")
    : "";
  // The clouds fade out at a frame's edges in the gallery, since a cloud
  // cut by one frame isn't carried on into the next.
  const cloudMask = field
    ? "linear-gradient(to right, transparent 0%, #000 12%, #000 88%, transparent 100%)"
    : "";

  return `<div class="sky" style="position:absolute;inset:0;overflow:hidden">
    <div style="position:absolute;inset:0;${ground}"></div>
    ${stars ? `<div style="position:absolute;inset:0;background:#000;mix-blend-mode:screen">${stars}</div>` : ""}
    ${cloudLayer ? `<div style="position:absolute;inset:0;${cloudMask ? `-webkit-mask-image:${cloudMask};mask-image:${cloudMask}` : ""}">${cloudLayer}</div>` : ""}
  </div>`;
}

/** The stars at `level` of their full-night brightness, over `cover`: the
    clouds in black, hiding the stars behind them. */
function starsHTML(
  level: (left: number, top: number) => number,
  o: { width: number; height: number; grain: number; twinkle: number },
  cover: string,
) {
  const shown = STARS.slice(0, starCount(o.width, o.height))
    .map((star) => ({ star, level: level(star.left, star.top) }))
    .filter(({ level }) => level > 0.001);
  if (shown.length === 0) return "";
  return (
    shown
      .map(({ star, level }) => {
        const size = star.size * o.grain;
        const flicker = twinkleAt(star, o.twinkle);
        const body = star.sparkle
          ? `<svg viewBox="-1 -1 2 2" style="width:100%;height:100%;fill:currentColor;filter:drop-shadow(0 0 ${o.grain}px currentColor);transform:scale(${flicker.scale}) rotate(${flicker.rotate}deg)"><path d="${SPARKLE_PATH}"/></svg>`
          : `<div style="width:100%;height:100%;border-radius:50%;background:currentColor;box-shadow:0 0 ${size}px color-mix(in srgb, currentColor 60%, transparent)"></div>`;
        return `<div style="position:absolute;left:${star.left}%;top:${star.top}%;width:${size}px;height:${size}px;margin:${-size / 2}px 0 0 ${-size / 2}px;color:${star.tint};opacity:${star.brightness * level * flicker.opacity}">${body}</div>`;
      })
      .join("") + cover
  );
}

/** A star's twinkle at a moment, from the site's keyframes. */
function twinkleAt(star: (typeof STARS)[number], seconds: number) {
  const p = (((seconds / star.twinkle + star.phase) % 1) + 1) % 1;
  if (star.sparkle) {
    const keys: [number, number, number, number][] = [
      [0, 1, 1, 0],
      [0.25, 0.55, 0.55, 12],
      [0.45, 0.95, 1.1, -4],
      [0.7, 0.7, 0.75, 6],
      [1, 1, 1, 0],
    ];
    const [o, s, r] = interpolate(keys, p);
    return { opacity: o, scale: s, rotate: r };
  }
  const keys: [number, number, number, number][] = [
    [0, 1, 1, 0],
    [0.18, 0.5, 1, 0],
    [0.3, 0.9, 1, 0],
    [0.52, 0.65, 1, 0],
    [0.7, 1, 1, 0],
    [0.84, 0.4, 1, 0],
    [1, 1, 1, 0],
  ];
  const [o] = interpolate(keys, p);
  return { opacity: o, scale: 1, rotate: 0 };
}

function interpolate(keys: [number, number, number, number][], p: number) {
  const i = Math.max(0, keys.findIndex((k) => k[0] > p) - 1);
  const [a, b] = [keys[i], keys[Math.min(i + 1, keys.length - 1)]];
  const t = b[0] === a[0] ? 0 : (p - a[0]) / (b[0] - a[0]);
  const ease = (1 - Math.cos(Math.PI * t)) / 2;
  return [1, 2, 3].map((j) => a[j] + (b[j] - a[j]) * ease);
}

/** The text colours the widget and the watch face put over a sky
    (`TextColors`). */
export function inkOver(sky: Sky) {
  return sky.scheme === "light"
    ? {
        primary: "rgb(18,18,18)",
        label: "rgba(18,18,18,.55)",
        secondary: "#3f3f46",
      }
    : {
        primary: "rgb(250,250,250)",
        label: "rgba(250,250,250,.62)",
        secondary: "#c9c9ce",
      };
}
