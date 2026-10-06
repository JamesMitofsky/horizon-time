/**
 * The sky behind a moment: the colours it is painted, worked out from where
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
 * Nor is it one colour across the screen. The sky round a low sun glows
 * warm and bright, and the sky across from it is the bluer or dimmer one, so
 * the screen is painted as a glow centred on the sun: at each point, the
 * colour the whole sky would have if the sun stood nearer the warmth of the
 * golden hour (near the sun) or further from it (away from it). By day and by
 * night that changes nothing, since the colour holds either side of the
 * keyframes; through the golden hour and twilight the glow slides down the
 * same run of colours as the sun sinks, so the dark rises out of the far
 * side of the screen and the light drains toward the sun's.
 *
 * The sky sets the page's scheme instead, from its colour behind the middle
 * of the screen, where the page's content sits: light while it is pale enough
 * that dark text reads better on it, dark from the moment light text does. Text has to flip somewhere on a sky that darkens smoothly,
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
  /** The sky's colour behind the middle of the screen, as `#rrggbb`: satori
      reads no newer colour syntax. */
  color: string;
  /** The sky across the whole screen. */
  glow: Glow;
  /** How much of each cloud's own opacity shows, 0–1. Clouds fade into the
      night rather than glowing against it. */
  clouds: number;
}

/** The sky as a glow round the sun, for `glowGradient`. */
export interface Glow {
  /** Where the sun stands on the screen, as fractions of its width and
      height from the top left. */
  x: number;
  y: number;
  /** `GLOW_STOPS` colours, as `#rrggbb`, from the sun out to the far side of
      the sky, evenly spaced. */
  stops: string[];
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
   Behind the middle of the screen, through a mid-latitude dusk, the body
   text holds 4.5:1 or better, and captions 3:1 or better but for the few
   minutes either side of the scheme turning, where they bottom out at 2.7:1.
   Toward the screen's edges the glow (below) paints the sky as it stands a
   few degrees of sun either way, so text there dips lower around the turn. */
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

/* The screen is the sky seen facing south, squashed to fit: east on the left
   and west on the right, so the sun crosses it the way the planner's slider
   and the clouds run, the zenith at the top edge and the horizon along the
   bottom. A sun below the horizon stands below the screen, as far under its
   bottom edge as it is down the sky.

   How far the glow reaches, from the sun to the far side of the sky, as
   multiples of the screen's width and height. In those units the sun's
   eastward and upward offsets each span at most one: the projection squashes
   half the sky's width into the screen's and its full height into the
   screen's, so the far side of the sky is a screen's width away across it,
   and two of its heights from the zenith down to the nadir. */
const GLOW_REACH_X = 1;
const GLOW_REACH_Y = 2;

/** How many colours the glow is sampled at. The gradient between them is a
    straight line in sRGB, so enough that the keyframes' curve survives it. */
export const GLOW_STOPS = 13;

/** How far, in degrees, the glow moves the sun: the sky beside it is painted
    as the whole sky would be with the sun up to this much nearer
    `GLOW_WARMTH`, and the sky across from it as with the sun this much
    further from it. Enough to read as a glow across a phone's screen, not so
    much that the text's one scheme stops suiting the edges of it. */
const GLOW_SPREAD = 4;

/** The elevation the sky beside the sun is drawn toward: the keyframe that
    ends the golden hour, the warmest pale sky. Toward it is up through
    twilight, where the sky round the sun is the brighter, and down through
    the golden hour, where it is the warmer, so either side the glow is the
    right way round. The pull eases off as the sun nears it rather than
    turning over, so for the few minutes the sun stands right at it the sky
    is all but even, and never jumps. */
const GLOW_WARMTH = 4;

/** Where the page's content sits, as fractions of the screen's width and
    height: the sky behind it is the colour the page's scheme is read from. */
export const SKY_FOCUS = { x: 0.5, y: 0.5 };

/** The sky over `place` at `at`, its scheme read from the colour behind
    `focus` (see `SKY_FOCUS`). */
export function skyAt(
  at: Date,
  { latitude, longitude }: HorizonCoordinates,
  focus = SKY_FOCUS,
): Sky {
  /* Elevation is apparent, refraction included, which is the sky's actual
     light; azimuth runs clockwise from north. suncalc 2 gives both in
     degrees, where 1.x gave radians. */
  const { altitude, azimuth } = getPosition(at, latitude, longitude);
  const east = Math.sin(azimuth * RAD) * Math.cos(altitude * RAD);
  const up = Math.sin(altitude * RAD);
  const x = (1 - east) / 2;
  const y = 1 - up;

  /** The elevation the sky is painted as a given distance from the sun, 0
      there and 1 at the far side of the sky: moved toward `GLOW_WARMTH` by
      the cosine of the angle out to it, as near as a squashed sky can say,
      so away from it past a right angle. `tanh` never moves it past
      `GLOW_WARMTH` and eases the pull off as the sun nears it. */
  const toward = Math.tanh((GLOW_WARMTH - altitude) / GLOW_SPREAD);
  const seen = (distance: number) =>
    altitude + GLOW_SPREAD * toward * Math.cos(Math.PI * Math.min(distance, 1));
  const behind = Math.hypot(
    (focus.x - x) / GLOW_REACH_X,
    (focus.y - y) / GLOW_REACH_Y,
  );

  const { color, clouds } = tintAt(seen(behind));
  const rgb = linearSrgb(color);
  return {
    scheme: luminance(rgb) >= SCHEME_TURN ? "light" : "dark",
    color: hex(rgb),
    glow: {
      x,
      y,
      stops: Array.from({ length: GLOW_STOPS }, (_, i) =>
        hex(linearSrgb(tintAt(seen(i / (GLOW_STOPS - 1))).color)),
      ),
    },
    clouds,
  };
}

/** A glow as a CSS radial gradient. Given as strings so the page can paint it
    from custom properties, which ease from one sky to the next where a
    gradient itself cannot; satori is given the colours themselves. */
export const glowGradient = (
  [x, y]: readonly [string, string],
  stops: readonly string[],
) =>
  `radial-gradient(ellipse ${GLOW_REACH_X * 100}% ${GLOW_REACH_Y * 100}% at ${x} ${y}, ${stops
    .map((stop, i) => `${stop} ${(i / (stops.length - 1)) * 100}%`)
    .join(", ")})`;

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
