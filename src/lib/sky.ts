/**
 * The sky behind a moment: the colour it is painted, worked out from how high
 * the sun stands at that moment's place, and the clouds drifting across it.
 * One source for the page's backdrop (`Sky.svelte`) and the shared moment's
 * link-preview image, so the two always show the same sky for the same moment.
 *
 * The colour follows the sun's elevation rather than the clock: blue by day,
 * warm either side of a crossing, lavender through twilight, deep at night.
 * Each scheme has its own palette, held to what that scheme's text can stand
 * on: the light one stays pale enough for its grey captions, the dark one dark
 * enough for its light ones. Within those bounds, night is as deep as it gets.
 */
import { getPosition } from "suncalc";
import type { HorizonCoordinates } from "@/lib/horizon-time";

export type SkyScheme = "light" | "dark";

/** How one scheme paints the sky at one moment. */
export interface SkyTint {
  /** The sky's colour, as `#rrggbb`: satori reads no newer colour syntax. */
  color: string;
  /** How much of each cloud's own opacity shows, 0–1. Clouds fade into the
      night rather than glowing against it. */
  clouds: number;
}

export type Sky = Record<SkyScheme, SkyTint>;

/** A colour as OKLCH: lightness 0–1, chroma, hue in degrees. */
type Oklch = readonly [l: number, c: number, h: number];

interface Keyframe {
  /** The sun's elevation, in degrees above the horizon. */
  elevation: number;
  light: { color: Oklch; clouds: number };
  dark: { color: Oklch; clouds: number };
}

/* Ordered by elevation. Between two keyframes the colour is blended in OKLab
   rather than swung round the hue wheel, so the warm morning sky fades to a
   pale haze on its way to blue instead of turning green; below the first
   keyframe and above the last it holds. The breakpoints sit where the sky's
   look changes: -18° is astronomical night, -9° the middle of nautical
   twilight, -2° just under the horizon, 4° the end of the golden hour, and by
   12° it is plain day.

   Lightness is the bound, not the taste. Captions on the page are gray-500,
   4.8:1 on white: the light palette keeps them at 3.6:1 or better, and the
   dark palette keeps them at 3.3:1 or better, against 4.1:1 on its old
   near-black. Any deeper and the captions stop reading. */
const KEYFRAMES: readonly Keyframe[] = [
  {
    elevation: -18,
    light: { color: [0.9, 0.03, 265], clouds: 0.55 },
    dark: { color: [0.17, 0.03, 265], clouds: 0.12 },
  },
  {
    elevation: -9,
    light: { color: [0.905, 0.035, 305], clouds: 0.7 },
    dark: { color: [0.21, 0.04, 295], clouds: 0.18 },
  },
  {
    elevation: -2,
    light: { color: [0.92, 0.04, 35], clouds: 0.85 },
    dark: { color: [0.24, 0.045, 30], clouds: 0.24 },
  },
  {
    elevation: 4,
    light: { color: [0.93, 0.045, 75], clouds: 0.95 },
    dark: { color: [0.25, 0.04, 60], clouds: 0.28 },
  },
  {
    elevation: 12,
    light: { color: [0.915, 0.045, 228], clouds: 1 },
    dark: { color: [0.25, 0.045, 238], clouds: 0.3 },
  },
];

const RAD = Math.PI / 180;

/** The sun's elevation above the horizon, in degrees, at `at` and `place` —
    apparent, refraction included, which is the sky's actual light. suncalc 2
    gives it in degrees already, where 1.x gave radians. */
export const sunElevation = (
  at: Date,
  { latitude, longitude }: HorizonCoordinates,
) => getPosition(at, latitude, longitude).altitude;

/** The sky over `place` at `at`, in both schemes. */
export function skyAt(at: Date, place: HorizonCoordinates): Sky {
  const elevation = sunElevation(at, place);
  return { light: tintAt(elevation, "light"), dark: tintAt(elevation, "dark") };
}

/** The tint one scheme paints at a given solar elevation. */
export function tintAt(elevation: number, scheme: SkyScheme): SkyTint {
  const upper = KEYFRAMES.findIndex((k) => k.elevation > elevation);
  const [from, to] =
    upper === -1
      ? [KEYFRAMES.at(-1)!, KEYFRAMES.at(-1)!]
      : upper === 0
        ? [KEYFRAMES[0], KEYFRAMES[0]]
        : [KEYFRAMES[upper - 1], KEYFRAMES[upper]];
  const t =
    from === to
      ? 0
      : (elevation - from.elevation) / (to.elevation - from.elevation);
  const a = oklab(from[scheme].color);
  const b = oklab(to[scheme].color);
  return {
    color: hex(a.map((v, i) => lerp(v, b[i], t)) as [number, number, number]),
    clouds: lerp(from[scheme].clouds, to[scheme].clouds, t),
  };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const oklab = ([l, c, h]: Oklch): [number, number, number] => [
  l,
  c * Math.cos(h * RAD),
  c * Math.sin(h * RAD),
];

/** OKLab to `#rrggbb`, by Björn Ottosson's published matrices. A channel
    outside sRGB is clipped — the warm light keyframes brush the edge of the
    gamut, and a clipped red there is no different to the eye. */
function hex([l, a, b]: [number, number, number]): string {
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
  return `#${linear
    .map((v) => {
      const c = Math.min(Math.max(v, 0), 1);
      const srgb = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
      return Math.round(srgb * 255)
        .toString(16)
        .padStart(2, "0");
    })
    .join("")}`;
}

/* ── Clouds ──────────────────────────────────────────────────────────────── */

export type CloudImage = "cloud-1" | "cloud-3";

/** One cloud drifting left to right across the sky, forever. */
export interface Cloud {
  image: CloudImage;
  /** Distance from the top, as a percentage of the sky's height. */
  top: number;
  /** Width, as a percentage of the sky's width. */
  width: number;
  /** Seconds into its drift the cloud already is when the sky appears, so the
      sky is full from the first frame rather than empty until one wanders in. */
  head: number;
  /** Its opacity in full daylight; `SkyTint.clouds` scales it. */
  opacity: number;
  /** Seconds one crossing takes. */
  duration: number;
}

/* Larger clouds read as nearer, so they drift faster: a crossing's length is
   inversely proportional to the cloud's width, and the smallest, most distant
   clouds all but hang still. Seconds = DRIFT_SCALE / width. */
const DRIFT_SCALE = 10800;

/** Where a cloud's drift starts and ends, as a percentage of the sky's width:
    wholly off its left edge, then wholly off its right. */
export const DRIFT_FROM = -45;
export const DRIFT_TO = 145;

export const CLOUDS: readonly Cloud[] = [
  { image: "cloud-1", top: 8, width: 12, head: 284, opacity: 0.5 },
  { image: "cloud-3", top: 34, width: 28, head: 65, opacity: 0.5 },
  { image: "cloud-1", top: 55, width: 9, head: 790, opacity: 0.35 },
  { image: "cloud-3", top: 74, width: 15, head: 398, opacity: 0.45 },
].map((cloud) => ({
  ...cloud,
  image: cloud.image as CloudImage,
  duration: Math.round(DRIFT_SCALE / cloud.width),
}));

/** Where a cloud's left edge sits when the sky appears, as a percentage of
    the sky's width — the frame a still image of the sky shows. */
export const cloudStart = ({ head, duration }: Cloud) =>
  DRIFT_FROM + (DRIFT_TO - DRIFT_FROM) * ((head % duration) / duration);
