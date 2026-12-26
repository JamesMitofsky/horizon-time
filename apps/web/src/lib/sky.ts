/**
 * The sky behind a moment: the colours it is painted, worked out from where
 * the sun stands at that moment's place, the clouds drifting across it, and
 * by night the stars behind them.
 * One source for the page's backdrop (`Sky.svelte`) and the shared moment's
 * link-preview image, so the two always show the same sky for the same moment.
 * The iOS widget ports it (HorizonTimeKit's `Sky.swift`), held to it by
 * `fixtures/sky.json`: run `pnpm fixtures` after changing anything here.
 *
 * The colour follows the sun's elevation rather than the clock: blue by day,
 * warm either side of a crossing, rose and then lavender through twilight,
 * deep at night. Nothing about the reader enters into it — not their clock,
 * and not their device's colour scheme. It is one continuous sky: there is no
 * day sky and night sky to swap between, so no moment of the day, and no
 * drag of the planner's slider, can make it jump.
 *
 * Nor is it one colour across the screen. The sky round a low sun glows,
 * and the sky across from it is the dimmer, so the screen is painted as a
 * glow round the sun's place on it: at each point, the colour the whole sky
 * would have with the sun a little higher (near the sun) or a little lower
 * (away from it), so that it is the light that is round, as a glow is, and
 * the dark that closes in round it. The screen is the sky's dome squashed
 * to fit — east on the left and west on the right, the zenith at the top
 * and the horizon along the bottom — so the glow rises out of the
 * bottom-left corner, arcs up the screen as far as the sun climbs, and sets
 * into the bottom-right, a set sun sitting just below the frame. Through a
 * dawn each change of light grows out of the rising sun's corner; through a
 * dusk each comes in from the far side of the screen and reaches the setting
 * sun last. By day and by night none of it shows, since the colour holds
 * either side of the keyframes.
 *
 * The sky sets the page's scheme instead, from its colour behind the middle
 * of the screen, where the page's content sits: light while it is pale enough
 * that dark text reads better on it, dark from the moment light text does.
 * Text has to flip somewhere on a sky that darkens smoothly, and that is the
 * point where the flip costs least — the two read equally well there, so
 * neither side of it is the worse one to be on.
 */
import { getPosition } from "suncalc";
import type { HorizonCoordinates } from "@horizon-time/core";

export type SkyScheme = "light" | "dark";

/** The sky at one moment, and the scheme the page reads in under it. */
export interface Sky {
  /** Light while the sky is pale enough for dark text, dark after. */
  scheme: SkyScheme;
  /** The sky's colour behind the middle of the screen, as `#rrggbb`: satori
      reads no newer colour syntax. */
  color: string;
  /** The sky across the whole screen: `GLOW_STOPS` colours, as `#rrggbb`,
      from the sun's place on it out to its farthest corner, evenly spaced,
      for `glowGradient`. */
  glow: string[];
  /** Where on the screen the glow is centred, and how far it reaches. */
  glowCentre: GlowCentre;
  /** How much of each cloud's own opacity shows, 0–1. Clouds fade into the
      night rather than glowing against it. */
  clouds: number;
  /** How much of each star's own brightness shows, 0–1: none until the sky
      is deep enough for one to be seen, all of it by full night. */
  stars: number;
}

/** Where a glow sits on the screen, as fractions of its width and height:
    the sun's place, east on the left and the zenith at the top, with `y`
    past 1 for a sun below the horizon; and its reach, the distance from
    there to the screen's farthest corner, where the glow's last colour
    lands. */
export interface GlowCentre {
  x: number;
  y: number;
  reach: number;
}

/** A colour as OKLCH: lightness 0–1, chroma, hue in degrees. */
type Oklch = readonly [l: number, c: number, h: number];

interface Keyframe {
  /** The sun's elevation, in degrees above the horizon. */
  elevation: number;
  color: Oklch;
  clouds: number;
  stars: number;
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
   few degrees of sun either way, so text there dips lower around the turn.

   Stars come out as a real sky's do: the first few late in civil twilight,
   once it has dimmed past lavender, most of them by the end of nautical
   twilight, and all by full night. */
const KEYFRAMES: readonly Keyframe[] = [
  { elevation: -18, color: [0.11, 0.03, 265], clouds: 0.12, stars: 1 },
  { elevation: -12, color: [0.16, 0.04, 282], clouds: 0.18, stars: 0.7 },
  { elevation: -7, color: [0.32, 0.055, 305], clouds: 0.3, stars: 0.15 },
  { elevation: -4, color: [0.57, 0.07, 10], clouds: 0.55, stars: 0 },
  { elevation: -1, color: [0.86, 0.055, 40], clouds: 0.85, stars: 0 },
  { elevation: 4, color: [0.93, 0.045, 75], clouds: 0.95, stars: 0 },
  { elevation: 12, color: [0.915, 0.045, 228], clouds: 1, stars: 0 },
];

/* The sky's relative luminance at which black text and white text read at
   the same contrast, (Y + 0.05) / 0.05 = 1.05 / (Y + 0.05): about 0.18.
   Paler than this, dark text reads better; deeper, light text does. */
const SCHEME_TURN = Math.sqrt(0.05 * 1.05) - 0.05;

const RAD = Math.PI / 180;

/** How many colours the glow is sampled at. The gradient between them is a
    straight line in sRGB, so enough that the keyframes' curve, and the
    glow's own turn from light to dark, survive it. */
export const GLOW_STOPS = 17;

/** How far, in degrees of elevation, the glow moves the sun: the sky at the
    sun's place is painted as the whole sky would be with the sun this much
    higher, and the sky in the screen's farthest corner from it with the sun
    this much lower. Enough to read as a glow across a phone's screen, not
    so much that the text's one scheme stops suiting the edges of it. */
const GLOW_SPREAD = 4;

/** How sharply the glow turns from the sun's colour to the far corner's,
    along the way between them. At 0 the turn would be a cosine, spread over
    the whole way; higher packs it into a narrower band, with each end's
    colour held further toward the middle. */
const GLOW_SHARPNESS = 1.5;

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
  /* Apparent elevation, refraction included, which is the sky's actual
     light, and azimuth clockwise from north. suncalc 2 gives both in degrees
     already, where 1.x gave radians. */
  const { altitude, azimuth } = getPosition(at, latitude, longitude);

  /* The sun's place on the screen: as far left as it stands east, with the
     zenith at the top edge and the horizon along the bottom, so it rises on
     the left and sets on the right. Its easting is flattened by its height, so a sun passing near the zenith, whose azimuth
     swings round in minutes, stays near the middle rather than sweeping the
     screen. */
  const x = (1 - Math.sin(azimuth * RAD) * Math.cos(altitude * RAD)) / 2;
  const y = 1 - altitude / 90;
  const reach = Math.hypot(Math.max(x, 1 - x), Math.max(y, 1 - y));

  /** The elevation the sky is painted as a given distance out from the sun,
      0 at its place and 1 at the screen's farthest corner: raised near the
      sun and lowered far from it, by `GLOW_SPREAD` at most. */
  const turn = (distance: number) =>
    Math.tanh(GLOW_SHARPNESS * Math.cos(Math.PI * distance)) /
    Math.tanh(GLOW_SHARPNESS);
  const seen = (distance: number) => altitude + GLOW_SPREAD * turn(distance);

  const { color, clouds, stars } = tintAt(
    seen(Math.hypot(focus.x - x, focus.y - y) / reach),
  );
  const rgb = linearSrgb(color);
  return {
    scheme: luminance(rgb) >= SCHEME_TURN ? "light" : "dark",
    color: hex(rgb),
    glow: Array.from({ length: GLOW_STOPS }, (_, i) =>
      hex(linearSrgb(tintAt(seen(i / (GLOW_STOPS - 1))).color)),
    ),
    glowCentre: { x, y, reach },
    clouds,
    stars,
  };
}

/** A glow as a CSS radial gradient: `stops` out from `centre` to the
    screen's farthest corner, every one given as a string so the page can
    paint them from custom properties, which ease from one sky to the next
    where a gradient itself cannot; satori is given the values themselves
    (`glowPercents`). */
export const glowGradient = (
  stops: readonly string[],
  centre: Record<keyof GlowCentre, string>,
) =>
  `radial-gradient(ellipse ${centre.reach} ${centre.reach} at ${centre.x} ${centre.y}, ${stops
    .map((stop, i) => `${stop} ${(i / (stops.length - 1)) * 100}%`)
    .join(", ")})`;

/** A glow's centre as the percentages of the screen `glowGradient` takes,
    its reach as the gradient's radii so that its last colour lands in the
    farthest corner. */
export const glowPercents = ({ x, y, reach }: GlowCentre) => ({
  x: percent(x),
  y: percent(y),
  reach: percent(reach),
});

const percent = (fraction: number) => `${+(fraction * 100).toFixed(2)}%`;

/** The colour, in OKLab, cloud cover and starlight the sky has at a solar
    elevation. */
function tintAt(elevation: number) {
  const upper = KEYFRAMES.findIndex((k) => k.elevation > elevation);
  const [from, to] =
    upper === -1
      ? [KEYFRAMES.at(-1)!, KEYFRAMES.at(-1)!]
      : upper === 0
        ? [KEYFRAMES[0]!, KEYFRAMES[0]!]
        : [KEYFRAMES[upper - 1]!, KEYFRAMES[upper]!];
  const t =
    from === to
      ? 0
      : (elevation - from.elevation) / (to.elevation - from.elevation);
  const a = oklab(from.color);
  const b = oklab(to.color);
  return {
    color: a.map((v, i) => lerp(v, b[i]!, t)) as Lab,
    clouds: lerp(from.clouds, to.clouds, t),
    stars: lerp(from.stars, to.stars, t),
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

/* ── Stars ───────────────────────────────────────────────────────────────── */

/** One star, fixed in the sky and twinkling. */
export interface Star {
  /** Where its centre sits, as percentages of the sky's width and height. */
  left: number;
  top: number;
  /** Its whole extent, in CSS pixels: a dot's diameter, or a sparkle's span
      from tip to tip. */
  size: number;
  /** A sparkle, with four rays, rather than a dot. Only the brightest are. */
  sparkle: boolean;
  /** Its opacity at full night, at the peak of its twinkle; `Sky.stars`
      scales it. */
  brightness: number;
  /** Its colour, as `#rrggbb`: stars run from blue-white to pale gold. */
  tint: string;
  /** Seconds one twinkle takes. Each star's differs, so they never pulse in
      step. */
  twinkle: number;
  /** How far into its twinkle the star is when the sky appears, 0–1. */
  phase: number;
}

/** CSS pixels of sky to each star: the screen shows as many as fit its area
    at this density (`starCount`), so a phone and a desktop show the same
    sky, not the desktop's stars crammed onto the phone. */
const STAR_AREA = 22_000;

/** The most stars any screen shows, enough to fill a large desktop one. */
const STAR_LIMIT = 100;

/** A four-pointed sparkle in a box from -1 to 1 each way, its sides drawn in
    toward the centre so it is all rays. */
export const SPARKLE_PATH =
  "M0-1C.07-.07.07-.07 1 0 .07.07.07.07 0 1-.07.07-.07.07-1 0-.07-.07-.07-.07 0-1Z";

const STAR_TINTS = ["#fffaf0", "#eef3ff", "#fff1dc"] as const;

/** How many of `STARS` a sky `width` by `height` CSS pixels shows: always
    the first ones, which are spread evenly over the sky however many are
    taken. */
export const starCount = (width: number, height: number) =>
  Math.min(STARS.length, Math.round((width * height) / STAR_AREA));

/* Placed along a Halton sequence, whose every run from the start is spread
   evenly over the square without falling into a grid, so a phone's handful
   and a desktop's hundred are both an even scatter: no clumps, no bare
   patches. Everything else is drawn from a seeded generator, so the page,
   on server and client, and its preview image all show the same stars, and
   a reload never rearranges the sky.

   Brightness is skewed as a real sky's is: most stars faint, a few bright,
   and only the brightest given rays. And all of them dim toward the
   horizon, where a real sky's stars are seen through more air. */
export const STARS: readonly Star[] = (() => {
  const random = mulberry32(0x5ca77e);
  return Array.from({ length: STAR_LIMIT }, (_, i) => {
    const x = halton(i + 1, 2);
    const y = halton(i + 1, 3);
    const magnitude = random() ** 3;
    const sparkle = magnitude > 0.42;
    const horizon = 1 - 0.55 * y ** 2;
    const tint = random();
    return {
      left: round(x * 100),
      top: round(y * 100),
      size: round(sparkle ? 8 + 10 * magnitude : 1.5 + 2.5 * magnitude),
      sparkle,
      brightness: round((0.5 + 0.5 * magnitude) * horizon),
      tint: STAR_TINTS[tint < 0.6 ? 0 : tint < 0.85 ? 1 : 2],
      twinkle: round(3 + 4 * random()),
      phase: round(random()),
    };
  });
})();

/** The `index`th term of the Halton sequence in `base`, in [0, 1). */
function halton(index: number, base: number) {
  let result = 0;
  for (let f = 1 / base, i = index; i > 0; i = Math.floor(i / base)) {
    result += f * (i % base);
    f /= base;
  }
  return result;
}

/** A small seeded generator of numbers in [0, 1). */
function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

function round(value: number) {
  return +value.toFixed(2);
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
