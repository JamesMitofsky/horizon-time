/**
 * Weeks of the sun wave (lib/sun-wave) laid out as a calendar: a row a week,
 * a column a day, the wave running on unbroken through each row. The days
 * are the place's own, midnight to midnight in its zone, so a column is the
 * day on the wall where the sky is; a 23- or 25-hour day is still one column,
 * its hours squeezed or stretched to fit.
 *
 * Shared by the page's island, which draws it for the reader's place, and
 * the shape the page is drawn in before that place is known, which is the
 * same rows with a plain wave and no dates (`PLAIN_WAVE`).
 */
import { daylightWithin, type HorizonCoordinates } from "@horizon-time/core";
import { phaseHeight, sunWave } from "@/lib/sun-wave";
import { zonedInstant } from "@/lib/zoned-time";

/** How many weeks are shown, and how many of them come before this one. */
export const WEEKS = 5;
const WEEKS_BEFORE = 1;
const DAYS = WEEKS * 7;

/** The box a week's wave is drawn in, in CSS pixels: its height, and the
    wave's full scale, the distance from the line through its middle that a
    phase of height 1 would reach (lib/sun-wave). A crest and trough
    together span about this, so tall enough a box holds the year's highest
    crest and lowest trough with the line kept still between them. Its
    width is the row's, so a wave is drawn in days across and pixels down. */
export const WAVE_AMPLITUDE = 50;
export const WAVE_HEIGHT = 108;
export const WAVE_LINE = WAVE_HEIGHT / 2;

/** How many times larger the change in day length from one day to the next
    is drawn than it is (see `SunWaveOptions`): enough that five weeks of
    autumn read as plainly shortening, where drawn as they are they read as
    nearly the same day over and over. Said on the page, beside the
    weeks, so nobody takes it for the sun's own. */
export const DAY_LENGTH_EXAGGERATION = 3;

/** Points the wave is drawn through each day, besides its crossings and
    turns: every quarter hour, a couple of pixels apart at the widest. */
const SAMPLES_PER_DAY = 96;

/** How close to the line counts as on it, for the ends of a daytime. */
const ON_LINE = 1e-9;

export interface SunDay {
  /** `YYYY-MM-DD`, in the place's zone. */
  date: string;
  isToday: boolean;
  isPast: boolean;
  /** The stretches of daytime within the day, or null where the sun doesn't
      cross the horizon there (see `daylightWithin`). */
  daylight: { from: Date; to: Date }[] | null;
}

export interface SunWeek {
  days: SunDay[];
  /** The whole wave, as an SVG path in days across and pixels down. */
  wave: string;
  /** Its daytimes alone: each the wave's stretch above the line. */
  daylight: string;
  /** The same daytimes closed along the line, to fill. */
  daylightArea: string;
}

export interface SunWeeks {
  weeks: SunWeek[];
  /** Today's daytime alone, as a path drawn from the start of today's
      column, for setting over every other day to measure it against. Null
      where today has no one daytime of its own: under polar day or night,
      or a sun up across midnight. */
  todayArc: string | null;
  /** Where an instant falls: the week it's in, how many days into that
      week, and the wave there. Null outside the weeks shown. */
  locate: (instant: number) => { week: number; x: number; y: number } | null;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The `YYYY-MM-DD` date `n` days from another. Worked in UTC, where every
    day is 24 hours, so no zone's DST can skip or repeat one. */
const addDays = (date: string, n: number) => {
  const [y, m, d] = date.split("-").map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + n));
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
};

/** The weekday of a `YYYY-MM-DD` date, as `Date#getDay` counts. */
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

const round = (n: number, places: number) => +n.toFixed(places);
const point = (x: number, value: number) =>
  `${round(x, 4)} ${round(WAVE_LINE - WAVE_AMPLITUDE * value, 2)}`;

/**
 * The weeks around `today` at `place`: the week before this one, this one,
 * and the weeks after it, each starting on `firstDay` (as `Date#getDay`
 * counts it).
 */
export function sunWeeks({
  today,
  place,
  timeZone,
  firstDay,
}: {
  /** `YYYY-MM-DD`, in `timeZone`. */
  today: string;
  place: HorizonCoordinates;
  timeZone: string;
  firstDay: number;
}): SunWeeks {
  const first = addDays(
    today,
    -((weekday(today) - firstDay + 7) % 7) - 7 * WEEKS_BEFORE,
  );
  const dates = Array.from({ length: DAYS + 1 }, (_, i) => addDays(first, i));
  /* Each day's first instant, and the next day's after the last. Non-null:
     every date here is built from numbers, so it always parses. */
  const starts = dates.map((date) => zonedInstant(date, "00:00", timeZone)!);
  const bounds = starts.map((d) => d.getTime());

  const wave = sunWave(starts[0], starts[DAYS], place, {
    exaggeration: DAY_LENGTH_EXAGGERATION,
  });

  /** How many days into the grid an instant is, by the day it falls in and
      how far through that day. */
  const gridX = (instant: number) => {
    let day = 0;
    while (day < DAYS - 1 && bounds[day + 1] <= instant) day++;
    return day + (instant - bounds[day]) / (bounds[day + 1] - bounds[day]);
  };

  let todayArc: string | null = null;

  const weeks = Array.from({ length: WEEKS }, (_, week): SunWeek => {
    const from = week * 7;
    const instants = [
      ...Array.from({ length: 7 * SAMPLES_PER_DAY + 1 }, (_, k) => {
        const day = from + Math.floor(k / SAMPLES_PER_DAY);
        if (day === from + 7) return bounds[day];
        const t = (k % SAMPLES_PER_DAY) / SAMPLES_PER_DAY;
        return bounds[day] + t * (bounds[day + 1] - bounds[day]);
      }),
      ...wave.keyInstants.filter(
        (t) => t >= bounds[from] && t < bounds[from + 7],
      ),
    ].sort((a, b) => a - b);
    const points = instants.map((t) => ({
      x: gridX(t) - from,
      value: wave.at(t),
    }));

    /* The daytimes: each run of points on or above the line, less any run
       that only touches it. Each starts and ends on the line, at a sunrise
       and a sunset, unless the row's edge cuts it off. */
    const runs: (typeof points)[] = [];
    let run: typeof points = [];
    for (const p of points) {
      if (p.value >= -ON_LINE) run.push(p);
      else if (run.length) {
        runs.push(run);
        run = [];
      }
    }
    if (run.length) runs.push(run);
    const daytimes = runs.filter((r) => r.some((p) => p.value > ON_LINE));

    const path = (run: typeof points, shift = 0) =>
      `M${run.map((p) => point(p.x - shift, p.value)).join("L")}`;

    /* Today's daytime: the one that runs over the most of today's column,
       so long as it is wholly within the row and shorter than a day and a
       half, which only a day with its own sunrise and sunset is. */
    const column = dates.slice(from, from + 7).indexOf(today);
    if (column !== -1) {
      const overlap = (r: typeof points) =>
        Math.min(r.at(-1)!.x, column + 1) - Math.max(r[0].x, column);
      const own = daytimes
        .filter(
          (r) =>
            overlap(r) > 0 &&
            r.at(-1)!.x - r[0].x < 1.5 &&
            Math.abs(r[0].value) <= ON_LINE &&
            Math.abs(r.at(-1)!.value) <= ON_LINE,
        )
        .sort((a, b) => overlap(b) - overlap(a))[0];
      if (own) todayArc = path(own, column);
    }

    return {
      days: dates.slice(from, from + 7).map((date, i) => ({
        date,
        isToday: date === today,
        isPast: date < today,
        daylight: daylightWithin(
          { start: starts[from + i], end: starts[from + i + 1] },
          place,
        ),
      })),
      wave: path(points),
      daylight: daytimes.map((r) => path(r)).join(""),
      daylightArea: daytimes
        .map((r) => `${path(r)}L${point(r.at(-1)!.x, 0)}L${point(r[0].x, 0)}Z`)
        .join(""),
    };
  });

  return {
    weeks,
    todayArc,
    locate: (instant) => {
      if (instant < bounds[0] || instant >= bounds[DAYS]) return null;
      const x = gridX(instant);
      const week = Math.floor(x / 7);
      return { week, x: x - week * 7, y: wave.at(instant) };
    },
  };
}

/** A week's wave before there is a place to read the sun at: one plain sine
    a day, cresting at noon, as the shape the real wave will take — an
    equinox's, its days and nights alike. */
export const PLAIN_WAVE = `M${Array.from({ length: 7 * 48 + 1 }, (_, k) =>
  point(
    k / 48,
    -phaseHeight(12 * 3_600_000) * Math.cos((2 * Math.PI * k) / 48),
  ),
).join("L")}`;
