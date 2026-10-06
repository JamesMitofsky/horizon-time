/**
 * The sky behind a moment: the colour it is painted, worked out from how high
 * the sun stands at that moment's place, and the clouds drifting across it.
 * One source for the page's backdrop (`Sky.svelte`) and the shared moment's
 * link-preview image, so the two always show the same sky for the same moment.
 *
 * The colour follows the sun's elevation rather than the clock: blue by day,
 * warm either side of a crossing, rose and then lavender through twilight,
 * deep at night. Nothing about the reader enters into it — not their clock,
 * and not their device's colour scheme. It is one continuous sky: there is no
 * day sky and night sky to swap between, so no moment of the day, and no
 * drag of the planner's slider, can make it jump.
 *
 * The sky sets the page's scheme instead, from its own colour: light while it
 * is pale enough that dark text reads better on it, dark from the moment
 * light text does. Text has to flip somewhere on a sky that darkens smoothly,
 * and that is the point where the flip costs least — the two read equally
 * well there, so neither side of it is the worse one to be on.
 */
import { getPosition } from "suncalc";
import type { HorizonCoordinates } from "@/lib/horizon-time";

export type SkyScheme = "light" | "dark";

/** The sky at one moment, and the scheme the page reads in under it. */
export interface Sky {
  /** Light while the sky is pale enough for dark text, dark after. */
  scheme: SkyScheme;
  /** The sky's colour, as `#rrggbb`: satori reads no newer colour syntax. */
  color: string;
  /** How much of each cloud's own opacity shows, 0–1. Clouds fade into the
      night rather than glowing against it. */
  clouds: number;
  /** The colour's OKLab lightness, 0–1: which way a change of sky goes. */
  lightness: number;
  /** Where the sun stands, as the eastward and upward parts of a unit vector
      pointing at it, each -1–1. The northward part is left out: it is the
      one a sky drawn facing south (`Sky.svelte`) has no use for. */
  sun: { east: number; up: number };
}

/** A colour as OKLCH: lightness 0–1, chroma, hue in degrees. */
type Oklch = readonly [l: number, c: number, h: number];

interface Keyframe {
  /** The sun's elevation, in degrees above the horizon. */
  elevation: number;
  color: Oklch;
  clouds: number;
}

/* Ordered by elevation. Between two keyframes the colour is blended in OKLab
   rather than swung round the hue wheel, so the warm evening sky fades to a
   pale haze on its way to blue instead of turning green; below the first
   keyframe and above the last it holds.

   The breakpoints sit where a real sky's look changes. By 12° it is plain
   day, and 4° ends the golden hour. The sun crosses the horizon at about
   -0.35° (refraction lifts it), and the sky is still bright there — it is
   civil twilight, down to -6°, that takes the light out of it, so most of the
   fall in lightness is spent between -1° and -7°: warm at the crossing, rose
   as it dims, lavender by the end of civil twilight. -12° ends nautical
   twilight and -18° is full night, as deep as the sky gets.

   Lightness is spread over that fall rather than dropped in one step, so the
   sky darkens at the pace the sun sinks — about half an hour from pale to
   deep at mid-latitudes, longer nearer the poles. On the way it passes
   through mid-tones, which no fixed text colour reads well on; that is why
   the page's secondary text is thinned ink rather than grey (global.css).
   Through a mid-latitude dusk the body text holds 4.5:1 or better, and
   captions 3:1 or better but for the few minutes either side of the scheme
   turning, where they bottom out at 2.7:1. */
const KEYFRAMES: readonly Keyframe[] = [
  { elevation: -18, color: [0.11, 0.03, 265], clouds: 0.12 },
  { elevation: -12, color: [0.16, 0.04, 282], clouds: 0.18 },
  { elevation: -7, color: [0.32, 0.055, 305], clouds: 0.3 },
  { elevation: -4, color: [0.57, 0.07, 10], clouds: 0.55 },
  { elevation: -1, color: [0.86, 0.055, 40], clouds: 0.85 },
  { elevation: 4, color: [0.93, 0.045, 75], clouds: 0.95 },
  { elevation: 12, color: [0.915, 0.045, 228], clouds: 1 },
];

/* The sky's relative luminance at which black text and white text read at
   the same contrast, (Y + 0.05) / 0.05 = 1.05 / (Y + 0.05): about 0.18.
   Paler than this, dark text reads better; deeper, light text does. */
const SCHEME_TURN = Math.sqrt(0.05 * 1.05) - 0.05;

const RAD = Math.PI / 180;

/** The sky over `place` at `at`. */
export function skyAt(
  at: Date,
  { latitude, longitude }: HorizonCoordinates,
): Sky {
  /* Elevation is apparent, refraction included, which is the sky's actual
     light; azimuth runs clockwise from north. suncalc 2 gives both in
     degrees, where 1.x gave radians. */
  const { altitude, azimuth } = getPosition(at, latitude, longitude);
  const { color, clouds } = tintAt(altitude);
  const rgb = linearSrgb(color);
  return {
    scheme: luminance(rgb) >= SCHEME_TURN ? "light" : "dark",
    color: hex(rgb),
    clouds,
    lightness: color[0],
    sun: {
      east: Math.sin(azimuth * RAD) * Math.cos(altitude * RAD),
      up: Math.sin(altitude * RAD),
    },
  };
}

/** The colour, in OKLab, and cloud cover the sky has at a solar elevation. */
function tintAt(elevation: number) {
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
  const a = oklab(from.color);
  const b = oklab(to.color);
  return {
    color: a.map((v, i) => lerp(v, b[i], t)) as Lab,
    clouds: lerp(from.clouds, to.clouds, t),
  };
}

type Lab = [l: number, a: number, b: number];
type Rgb = [r: number, g: number, b: number];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const oklab = ([l, c, h]: Oklch): Lab => [
  l,
  c * Math.cos(h * RAD),
  c * Math.sin(h * RAD),
];

/** OKLab to linear sRGB, by Björn Ottosson's published matrices. A channel
    outside sRGB is clipped — the warm keyframes brush the edge of the gamut,
    and a clipped red there is no different to the eye. */
function linearSrgb([l, a, b]: Lab): Rgb {
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ].map((v) => Math.min(Math.max(v, 0), 1)) as Rgb;
}

/** WCAG relative luminance of a linear sRGB colour. */
const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Linear sRGB to `#rrggbb`. */
const hex = (rgb: Rgb) =>
  `#${rgb
    .map((c) => {
      const srgb = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
      return Math.round(srgb * 255)
        .toString(16)
        .padStart(2, "0");
    })
    .join("")}`;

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
  /** Its opacity in full daylight; `Sky.clouds` scales it. */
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
