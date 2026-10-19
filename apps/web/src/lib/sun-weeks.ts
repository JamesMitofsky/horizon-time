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
import { sunWave } from "@/lib/sun-wave";
import { zonedInstant } from "@/lib/zoned-time";

/** How many weeks are shown, and how many of them come before this one. */
export const WEEKS = 5;
const WEEKS_BEFORE = 1;
const DAYS = WEEKS * 7;

/** The box a week's wave is drawn in, in CSS pixels: its height, and how
    far the crest and trough stand from the line through its middle. Its
    width is the row's, so a wave is drawn in days across and pixels down. */
export const WAVE_HEIGHT = 84;
export const WAVE_AMPLITUDE = 28;
export const WAVE_LINE = WAVE_HEIGHT / 2;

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

  const wave = sunWave(starts[0], starts[DAYS], place);

  /** How many days into the grid an instant is, by the day it falls in and
      how far through that day. */
  const gridX = (instant: number) => {
    let day = 0;
    while (day < DAYS - 1 && bounds[day + 1] <= instant) day++;
    return day + (instant - bounds[day]) / (bounds[day + 1] - bounds[day]);
  };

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

    const path = (run: typeof points) =>
      `M${run.map((p) => point(p.x, p.value)).join("L")}`;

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
      daylight: daytimes.map(path).join(""),
      daylightArea: daytimes
        .map((r) => `${path(r)}L${point(r.at(-1)!.x, 0)}L${point(r[0].x, 0)}Z`)
        .join(""),
    };
  });

  return {
    weeks,
    locate: (instant) => {
      if (instant < bounds[0] || instant >= bounds[DAYS]) return null;
      const x = gridX(instant);
      const week = Math.floor(x / 7);
      return { week, x: x - week * 7, y: wave.at(instant) };
    },
  };
}

/** A week's wave before there is a place to read the sun at: one plain sine
    a day, cresting at noon, as the shape the real wave will take. */
export const PLAIN_WAVE = `M${Array.from({ length: 7 * 48 + 1 }, (_, k) =>
  point(k / 48, -Math.cos((2 * Math.PI * k) / 48)),
).join("L")}`;
