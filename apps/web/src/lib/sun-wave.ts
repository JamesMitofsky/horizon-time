/**
 * The sun's days drawn as one wave: above a line for daytime, below it for
 * nighttime, crossing it at each sunrise and sunset. Every sun cycle is one
 * period, whatever its share of light, so the wave's height says nothing and
 * its timing says everything: the crest is the middle of the daytime, the
 * trough the middle of the night, and the line is crossed exactly when the
 * sun crosses the horizon. A long summer day is a wide hump over a narrow
 * dip, a winter one the reverse, so the amount of sun in a day is the width
 * of the wave above the line.
 *
 * The wave's four quarters are Horizon Time's four labels: rising toward the
 * crest is pastrise, falling from it tilset, falling toward the trough
 * pastset, and rising from it tilrise. The crest and trough land on the
 * phase midpoints where `horizonTime` switches from one to the next.
 *
 * Within each quarter the phase is eased rather than run at a constant rate.
 * At a constant rate the wave would kink at every crossing, since the daytime
 * and the nighttime either side of it run at different speeds through their
 * half-turns. A cubic Hermite in each quarter instead meets the crossing at
 * one rate shared by the phases either side and reaches the midpoint at its
 * own phase's plain rate, so the wave turns smoothly everywhere.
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

interface Crossing {
  at: number;
  kind: HorizonCrossing;
}

interface Phase {
  from: number;
  to: number;
  /** 0 for a daytime, which rises from the line, π for a nighttime. */
  base: number;
}

/** One cubic Hermite from 0 to 1 over `s` in [0, 1], leaving at slope `m0`
    and arriving at slope `m1`. Monotone for slopes from 0 to 3, which every
    caller stays within. */
const hermite = (s: number, m0: number, m1: number) => {
  const s2 = s * s;
  const s3 = s2 * s;
  return (s3 - 2 * s2 + s) * m0 + (3 * s2 - 2 * s3) + (s3 - s2) * m1;
};

export interface SunWave {
  /** The wave at an instant, from -1 at the trough to 1 at the crest. */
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
  const phases: (Phase | null)[] = crossings.slice(1).map((next, i) => {
    const from = crossings[i];
    return from.kind !== next.kind && next.at - from.at < LONGEST_PHASE_MS
      ? {
          from: from.at,
          to: next.at,
          base: from.kind === "sunrise" ? 0 : Math.PI,
        }
      : null;
  });

  /* The rate, in radians a millisecond, at which the wave passes through
     each crossing: one half-turn over the mean of the phases either side,
     so both meet it at the same slope. A crossing with only one phase
     beside it takes that phase's own rate. */
  const length = (p: Phase | null) => (p ? p.to - p.from : null);
  const rates = crossings.map((_, i) => {
    const before = length(phases[i - 1] ?? null);
    const after = length(phases[i] ?? null);
    if (before !== null && after !== null)
      return (2 * Math.PI) / (before + after);
    const only = before ?? after;
    return only === null ? 0 : Math.PI / only;
  });

  const flat = (instant: number) =>
    getPosition(new Date(instant), latitude, longitude).altitude >
    APPARENT_HORIZON
      ? 1
      : -1;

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

    /* Each half of the phase is a quarter-turn. Slopes are measured against
       that quarter's plain rate, π over the phase's length, which is the
       rate at the midpoint. */
    const span = phase.to - phase.from;
    const half = span / 2;
    const elapsed = instant - phase.from;
    const theta =
      elapsed < half
        ? phase.base +
          (Math.PI / 2) *
            hermite(elapsed / half, (rates[lo] * span) / Math.PI, 1)
        : phase.base +
          Math.PI / 2 +
          (Math.PI / 2) *
            hermite(
              (elapsed - half) / half,
              1,
              (rates[lo + 1] * span) / Math.PI,
            );
    return Math.sin(theta);
  };

  const keyInstants = [
    ...crossings.map((c) => c.at),
    ...phases.flatMap((p) => (p ? [(p.from + p.to) / 2] : [])),
  ]
    .filter((t) => t >= start.getTime() && t < end.getTime())
    .sort((a, b) => a - b);

  return { at, keyInstants };
}
