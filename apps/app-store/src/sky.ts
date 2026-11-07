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

  const stars =
    sky.stars > 0.001
      ? STARS.slice(0, starCount(width, height))
          .map((star) => {
            const size = star.size * grain;
            const flicker = twinkleAt(star, twinkle);
            const body = star.sparkle
              ? `<svg viewBox="-1 -1 2 2" style="width:100%;height:100%;fill:currentColor;filter:drop-shadow(0 0 ${grain}px currentColor);transform:scale(${flicker.scale}) rotate(${flicker.rotate}deg)"><path d="${SPARKLE_PATH}"/></svg>`
              : `<div style="width:100%;height:100%;border-radius:50%;background:currentColor;box-shadow:0 0 ${size}px color-mix(in srgb, currentColor 60%, transparent)"></div>`;
            return `<div style="position:absolute;left:${star.left}%;top:${star.top}%;width:${size}px;height:${size}px;margin:${-size / 2}px 0 0 ${-size / 2}px;color:${star.tint};opacity:${star.brightness * sky.stars * flicker.opacity}">${body}</div>`;
          })
          .join("") +
        (clouds
          ? CLOUDS.map(
              (cloud) =>
                `<img src="${IMAGES[cloud.image]}" style="position:absolute;left:${drifted(cloud)}%;top:${cloud.top}%;width:${cloud.width}%;filter:brightness(0)">`,
            ).join("")
          : "")
      : "";

  const cloudLayer = clouds
    ? CLOUDS.map(
        (cloud) =>
          `<img src="${IMAGES[cloud.image]}" style="position:absolute;left:${drifted(cloud)}%;top:${cloud.top}%;width:${cloud.width}%;opacity:${cloud.opacity * sky.clouds}">`,
      ).join("")
    : "";

  return `<div class="sky" style="position:absolute;inset:0;overflow:hidden">
    <div style="position:absolute;inset:0;${ground}"></div>
    ${stars ? `<div style="position:absolute;inset:0;background:#000;mix-blend-mode:screen">${stars}</div>` : ""}
    ${cloudLayer}
  </div>`;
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
