/**
 * The sun's days drawn as one wave: above a line for daytime, below it for
 * nighttime, crossing it at each sunrise and sunset. Every sun cycle is one
 * period: the crest is the middle of the daytime, the trough the middle of
 * the night, and the line is crossed exactly when the sun crosses the
 * horizon.
 *
 * A phase's length sets both its width and its height. A long summer day is
 * a wide, tall hump over a narrow, shallow dip, and a winter one the
 * reverse. The crest and trough together always span the same height, so as
 * the days shorten the whole wave sinks against the line, more of it below
 * and less above, as the sun itself spends less of the day up. Width alone
 * would show the change honestly but faintly: five weeks of autumn move a
 * sunset by an hour or so, a few percent of a day's column. Height reads at
 * a glance. It is measured on one fixed scale (`phaseHeight`), the same at
 * every place and season, so two days compare however far apart they are.
 *
 * Even read as height, a few weeks' change is gentle, so it can be
 * exaggerated (`exaggeration`): each phase is drawn as though it differed
 * from the window's average phase of its kind that many times as much as it
 * does. The average is the window's own, so when the window moves on a week
 * every height shifts a little with it.
 * The average itself stays where it is, so a window in December still sits
 * low and one in June high, and a place whose days hardly change still
 * hardly changes, since nothing small is made large out of nothing. Only
 * the heights are exaggerated: the crossings stay at the true sunrise and
 * sunset, so widths and times are never stretched.
 *
 * The wave's four quarters are Horizon Time's four labels: rising toward the
 * crest is pastrise, falling from it tilset, falling toward the trough
 * pastset, and rising from it tilrise. The crest and trough land on the
 * phase midpoints where `horizonTime` switches from one to the next.
 *
 * Within each quarter the phase is eased rather than run at a constant rate.
 * At a constant rate the wave would kink at every crossing, since the
 * daytime and the nighttime either side of it differ in length and height,
 * and so in how steeply each would meet the line. A cubic Hermite in each
 * quarter instead meets the crossing at one slope shared by the phases
 * either side and reaches the midpoint at its own phase's plain rate, so the
 * wave turns smoothly everywhere.
 *
 * Where the sun doesn't cross the horizon (polar day or night, see
 * `sunCrossings`), there's no phase to draw: the wave lies flat along its
 * crest while the sun is up and along its trough while it is down.
 */
import {
  CROSSING_ALTITUDE,
  sunCrossings,
  type HorizonCoordinates,
  type HorizonCrossing,
} from "@horizon-time/core";
import { getPosition } from "suncalc";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** A phase longer than this is two crossings with a missed one between them:
    with a crossing each day, no phase reaches it. */
const LONGEST_PHASE_MS = 30 * HOUR_MS;

/** The sun's apparent altitude at a crossing, in degrees. suncalc's
    `getPosition` gives the centre's altitude with refraction already added;
    `CROSSING_ALTITUDE` is the geometric one, refraction (34′) and
    semidiameter (16′) taken off, so apparent is that plus refraction. */
const APPARENT_HORIZON = CROSSING_ALTITUDE + 34 / 60;

/** The lowest a phase's crest or trough stands from the line, and so,
    since a cycle's two always span about 1, the highest is 1 less this. A
    floor rather than none, so even the shortest day keeps a hump to see. */
const LOWEST_HEIGHT = 0.08;

/** How far a phase's length runs from an even 12 hours before its height is
    most of the way to its extreme: a little over three-quarters of the way
    here, all but the last few percent at twice this. Three hours spreads a
    temperate year, about 9 to 15 hours of daylight, across most of the
    range without pinning its solstice months against either end, which
    leaves room for `exaggeration` to stretch a few weeks' change across it
    and still have that change show at the far end of autumn. */
const HEIGHT_SCALE_MS = 3 * HOUR_MS;

/**
 * How far a phase's crest or trough stands from the line, from
 * `LOWEST_HEIGHT` to 1 less it, by how long the phase runs: half at 12
 * hours, and toward each extreme on a curve that never quite gets there, so
 * a far-northern summer keeps changing where a straight scale would have
 * stopped against its limit. A day and the night beside it sum to about 24
 * hours and their heights to about 1, so a cycle spans the same height
 * whatever its share of light, and only where the line falls in it moves.
 */
export const phaseHeight = (lengthMs: number) =>
  LOWEST_HEIGHT +
  (1 - 2 * LOWEST_HEIGHT) *
    (0.5 + 0.5 * Math.tanh((lengthMs - 12 * HOUR_MS) / HEIGHT_SCALE_MS));

/** Where the wave lies under polar day, along its highest crest, and under
    polar night, along its lowest trough. */
const FLAT = 1 - LOWEST_HEIGHT;

interface Crossing {
  at: number;
  kind: HorizonCrossing;
}

interface Phase {
  from: number;
  to: number;
  /** 0 for a daytime, which rises from the line, π for a nighttime. */
  base: number;
  /** How far its crest or trough stands from the line (`phaseHeight`). */
  height: number;
}

export interface SunWaveOptions {
  /** How many times larger to draw each phase's difference in length from
      the window's average phase of its kind; 1 draws it as it is. */
  exaggeration?: number;
}

/** One cubic Hermite from 0 to 1 over `s` in [0, 1], leaving at slope `m0`
    and arriving at slope `m1`. Monotone for slopes from 0 to 3; callers stay
    well inside that, and the cap is only a guard. */
const hermite = (s: number, m0: number, m1: number) => {
  m0 = Math.min(m0, 3);
  m1 = Math.min(m1, 3);
  const s2 = s * s;
  const s3 = s2 * s;
  return (s3 - 2 * s2 + s) * m0 + (3 * s2 - 2 * s3) + (s3 - s2) * m1;
};

export interface SunWave {
  /** The wave at an instant: positive by day, negative by night, and
      never further from the line than 1, which no phase quite reaches. */
  at: (instant: number) => number;
  /** The crossings and phase midpoints within the window, in order: where
      the wave meets the line or turns, the instants a drawing of it must
      pass through exactly, so its humps begin and end on the line and peak
      at the crest. */
  keyInstants: number[];
}

/**
 * The wave at `place` for instants within `[start, end)`. Instants outside
 * still get a value, but the crossings beyond the window's margin aren't
 * known, so the wave there lies flat.
 */
export function sunWave(
  start: Date,
  end: Date,
  { latitude, longitude }: HorizonCoordinates,
  { exaggeration = 1 }: SunWaveOptions = {},
): SunWave {
  /* Every crossing from two days before the window to two days after it,
     so the phases at its edges are whole. Asked a whole day apart, suncalc
     hands back consecutive cycles, never skipping one; the same crossing
     reached twice is dropped. */
  const found: Crossing[] = [];
  for (
    let t = start.getTime() - 2 * DAY_MS;
    t <= end.getTime() + 2 * DAY_MS;
    t += DAY_MS
  ) {
    const { sunrise, sunset } = sunCrossings(new Date(t), latitude, longitude);
    if (sunrise) found.push({ at: sunrise.getTime(), kind: "sunrise" });
    if (sunset) found.push({ at: sunset.getTime(), kind: "sunset" });
  }
  found.sort((a, b) => a.at - b.at);
  const crossings = found.filter(
    (c, i) =>
      i === 0 ||
      c.kind !== found[i - 1].kind ||
      c.at - found[i - 1].at > MINUTE_MS,
  );

  /* The phases between consecutive crossings, or null for a span that isn't
     one — two of a kind in a row, or a gap too long — where a crossing went
     missing and the sun stayed up or down. */
  const spans = crossings.slice(1).map((next, i) => {
    const from = crossings[i];
    return from.kind !== next.kind && next.at - from.at < LONGEST_PHASE_MS
      ? { from: from.at, to: next.at, day: from.kind === "sunrise" }
      : null;
  });

  /* The average daytime and nighttime among those centred in the window:
     what each phase's length is exaggerated away from. */
  const average = (day: boolean) => {
    const lengths = spans.flatMap((p) =>
      p &&
      p.day === day &&
      (p.from + p.to) / 2 >= start.getTime() &&
      (p.from + p.to) / 2 < end.getTime()
        ? [p.to - p.from]
        : [],
    );
    return lengths.length
      ? lengths.reduce((a, b) => a + b, 0) / lengths.length
      : null;
  };
  const averages = { day: average(true), night: average(false) };

  const phases: (Phase | null)[] = spans.map((p) => {
    if (!p) return null;
    const length = p.to - p.from;
    const mean = p.day ? averages.day : averages.night;
    return {
      from: p.from,
      to: p.to,
      base: p.day ? 0 : Math.PI,
      height: phaseHeight(
        mean === null ? length : mean + exaggeration * (length - mean),
      ),
    };
  });

  /* How steeply each phase would meet the line at a constant rate, in
     wave a millisecond: a half-turn of its own height over its length. */
  const steepness = (p: Phase | null) =>
    p ? (p.height * Math.PI) / (p.to - p.from) : null;

  /* The slope at which the wave passes through each crossing, so both
     phases either side meet it there: their geometric mean, which asks each
     to bend from its own steepness by the same factor, the square root of
     their ratio, and so stays within what a monotone Hermite can take even
     where a shallow day meets a deep night. A crossing with only one phase
     beside it takes that phase's own. */
  const slopes = crossings.map((_, i) => {
    const before = steepness(phases[i - 1] ?? null);
    const after = steepness(phases[i] ?? null);
    if (before !== null && after !== null) return Math.sqrt(before * after);
    return before ?? after ?? 0;
  });

  const flat = (instant: number) =>
    getPosition(new Date(instant), latitude, longitude).altitude >
    APPARENT_HORIZON
      ? FLAT
      : -FLAT;

  const at = (instant: number) => {
    /* The last crossing at or before `instant`, by binary search. */
    let lo = 0;
    let hi = crossings.length - 1;
    if (hi < 0 || instant < crossings[0].at) return flat(instant);
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (crossings[mid].at <= instant) lo = mid;
      else hi = mid - 1;
    }
    const phase = phases[lo];
    if (!phase) return flat(instant);

    /* Each half of the phase is a quarter-turn. Its Hermite's slopes are
       measured against the phase's own steepness, which is the slope it
       keeps at the midpoint: at a crossing, the shared slope over it. */
    const span = phase.to - phase.from;
    const half = span / 2;
    const elapsed = instant - phase.from;
    const own = steepness(phase)!;
    const theta =
      elapsed < half
        ? phase.base +
          (Math.PI / 2) * hermite(elapsed / half, slopes[lo] / own, 1)
        : phase.base +
          Math.PI / 2 +
          (Math.PI / 2) *
            hermite((elapsed - half) / half, 1, slopes[lo + 1] / own);
    return phase.height * Math.sin(theta);
  };

  const keyInstants = [
    ...crossings.map((c) => c.at),
    ...phases.flatMap((p) => (p ? [(p.from + p.to) / 2] : [])),
  ]
    .filter((t) => t >= start.getTime() && t < end.getTime())
    .sort((a, b) => a - b);

  return { at, keyInstants };
}
