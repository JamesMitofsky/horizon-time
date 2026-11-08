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
import cloud1 from "../../web/src/assets/sky/cloud-1.webp";
import cloud3 from "../../web/src/assets/sky/cloud-3.webp";
import paperNoise from "../../web/src/assets/sky/paper-noise.webp";
import { PLACE } from "./model.ts";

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
  /** What the sky turns into at its left and right edges, where it meets a
      neighbouring screenshot's (`seamBetween`). */
  edges?: { left?: SkyEdge; right?: SkyEdge };
}

/** The sky at a seam between two screenshots: one column of colour, the
    same all the way across, top to bottom, and how much starlight shows. A
    column, because both frames have to paint exactly the same thing at the
    seam, and a glow is centred differently in each. */
export interface SkyEdge {
  stops: string[];
  stars: number;
}

/** How many colours a column is sampled at, top to bottom. */
const COLUMN_STOPS = 24;

/** The colours down one vertical line of a sky's glow, at `x` across it. */
export function skyColumn(sky: Sky, x = 0.5): string[] {
  const { x: cx, y: cy, reach } = sky.glowCentre;
  return Array.from({ length: COLUMN_STOPS }, (_, i) => {
    const y = i / (COLUMN_STOPS - 1);
    // The glow's ellipse has its radii in fractions of the width and of
    // the height, so distance here is in those fractions too.
    const t = Math.min(1, Math.hypot(x - cx, y - cy) / reach);
    const at = t * (sky.glow.length - 1);
    const i0 = Math.floor(at);
    return mixHex(
      sky.glow[i0],
      sky.glow[Math.min(i0 + 1, sky.glow.length - 1)],
      at - i0,
    );
  });
}

/** The seam between two screenshots' skies: halfway between them, so each
    frame only goes half the way toward its neighbour at its edge, and the
    two meet in the same colour. */
export function seamBetween(a: Sky, b: Sky): SkyEdge {
  const ca = skyColumn(a);
  const cb = skyColumn(b);
  return {
    stops: ca.map((c, i) => mixHex(c, cb[i], 0.5)),
    stars: (a.stars + b.stars) / 2,
  };
}

/** Two `#rrggbb` colours mixed in sRGB, as a CSS gradient mixes them. */
export function mixHex(a: string, b: string, t: number) {
  const ch = (hex: string, i: number) =>
    parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  return `#${[0, 1, 2]
    .map((i) =>
      Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** How far into the frame an edge's sky reaches, as a fraction of its
    width: the frame is its own sky beyond it. */
export const EDGE_REACH = 0.26;

/** A mask that's whole at the `side` edge and fades to nothing at
    `EDGE_REACH`, along an eased curve so there's no line where it ends. */
const edgeMask = (side: "left" | "right") => {
  const stops = Array.from({ length: 9 }, (_, k) => {
    const p = k / 8;
    const alpha = 1 - p * p * (3 - 2 * p);
    return `rgba(0,0,0,${alpha.toFixed(3)}) ${(p * EDGE_REACH * 100).toFixed(2)}%`;
  });
  return `linear-gradient(to ${side === "left" ? "right" : "left"}, ${stops.join(", ")})`;
};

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
  } = options;
  const centre = glowPercents(sky.glowCentre);
  const ground = `background-color:${sky.color};background-image:url(${paperNoise}),${glowGradient(
    sky.glow,
    centre,
  )};background-size:${128 * grain}px ${128 * grain}px, 100% 100%;background-repeat:repeat,no-repeat`;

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
  const stars = starsHTML(sky.stars, { width, height, grain, twinkle }, cover);

  const cloudLayer = clouds
    ? CLOUDS.map(
        (cloud) =>
          `<img src="${IMAGES[cloud.image]}" style="position:absolute;left:${drifted(cloud)}%;top:${cloud.top}%;width:${cloud.width}%;opacity:${cloud.opacity * sky.clouds}">`,
      ).join("")
    : "";

  // Over the frame's own sky, each edge's, fading in toward that edge; the
  // clouds fade out there, since a cloud cut by one frame's edge isn't
  // carried on into the next.
  const edge = (side: "left" | "right", e?: SkyEdge) => {
    if (!e) return "";
    const mask = edgeMask(side);
    const edgeStars = starsHTML(e.stars, { width, height, grain, twinkle }, "");
    return `<div style="position:absolute;inset:0;-webkit-mask-image:${mask};mask-image:${mask}">
      <div style="position:absolute;inset:0;background-color:${e.stops[Math.floor(e.stops.length / 2)]};background-image:url(${paperNoise}),linear-gradient(180deg, ${e.stops.join(", ")});background-size:${128 * grain}px ${128 * grain}px, 100% 100%;background-repeat:repeat,no-repeat"></div>
      ${edgeStars ? `<div style="position:absolute;inset:0;background:#000;mix-blend-mode:screen">${edgeStars}</div>` : ""}
    </div>`;
  };
  const left = options.edges?.left;
  const right = options.edges?.right;
  const cloudMask =
    left || right
      ? `linear-gradient(to right, ${left ? "transparent 0%, #000 12%" : "#000 0%"}, ${right ? "#000 88%, transparent 100%" : "#000 100%"})`
      : "";

  return `<div class="sky" style="position:absolute;inset:0;overflow:hidden">
    <div style="position:absolute;inset:0;${ground}"></div>
    ${stars ? `<div style="position:absolute;inset:0;background:#000;mix-blend-mode:screen">${stars}</div>` : ""}
    ${edge("left", left)}${edge("right", right)}
    ${cloudLayer ? `<div style="position:absolute;inset:0;${cloudMask ? `-webkit-mask-image:${cloudMask};mask-image:${cloudMask}` : ""}">${cloudLayer}</div>` : ""}
  </div>`;
}

/** The stars at `level` of their full-night brightness, over `cover`: the
    clouds in black, hiding the stars behind them. */
function starsHTML(
  level: number,
  o: { width: number; height: number; grain: number; twinkle: number },
  cover: string,
) {
  if (level <= 0.001) return "";
  return (
    STARS.slice(0, starCount(o.width, o.height))
      .map((star) => {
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
