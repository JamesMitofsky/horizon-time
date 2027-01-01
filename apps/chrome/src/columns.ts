/**
 * What's drawn over each of Calendar's day columns, with no DOM: that day's
 * light, cut as the apps' timelines cut it (day, golden hour, twilight and
 * night, `daylightZones`), and its own sunrise, sunset and Horizon Time
 * hours, which rule the grid in place of Calendar's clock hours. The gutter
 * reads one day, so in a week the other days' lines sit minutes from its
 * marks, and across a daylight-saving change an hour from them; each column
 * carries its own.
 *
 * Heights are clock hours since the date's midnight in Calendar's zone, as
 * the gutter's are, since Calendar lays its grid out by the clock.
 */
import {
  daylightZones,
  horizonFlipside,
  horizonTime,
  type CalendarDate,
  type DaylightPhase,
  type HorizonCoordinates,
} from "@horizon-time/core";
import { ABBREVIATIONS, gutterDay, type GutterLine } from "./gutter.ts";
import { addDays, clockTime, instantAt, sameDate, wallClock } from "./zoned.ts";

export interface Band {
  phase: DaylightPhase;
  /** Clock hours, 0–24. */
  from: number;
  to: number;
}

export interface ColumnDay {
  bands: Band[];
  crossings: { kind: "sunrise" | "sunset"; hours: number }[];
  /** Every line the gutter could show for this day (`gutterDay`), for
      ruling its hours as the gutter would label them. */
  lines: GutterLine[];
}

/** The hours `instant` sits at on `date`'s grid: past its end, 24. */
function heightOn(date: CalendarDate, instant: number, timeZone: string) {
  const clock = wallClock(instant, timeZone);
  return sameDate(clock.date, date) ? clock.hours : 24;
}

export function columnDay(
  date: CalendarDate,
  timeZone: string,
  coordinates: HorizonCoordinates,
): ColumnDay {
  const start = instantAt(date, 0, timeZone);
  const end = instantAt(addDays(date, 1), 0, timeZone);
  const bands: Band[] = [];
  for (const zone of daylightZones(
    { start: new Date(start), end: new Date(end) },
    coordinates,
  )) {
    // In the hour an autumn change repeats, the clock runs back; a band never
    // starts above where the last one ended.
    const from = Math.max(
      heightOn(date, zone.from.getTime(), timeZone),
      bands.at(-1)?.to ?? 0,
    );
    const to = Math.max(heightOn(date, zone.to.getTime(), timeZone), from);
    if (to > from) bands.push({ phase: zone.phase, from, to });
  }
  const lines = gutterDay(date, timeZone, coordinates);
  return {
    bands,
    crossings: lines.flatMap((line) =>
      line.crossing ? [{ kind: line.crossing, hours: line.hours }] : [],
    ),
    lines,
  };
}

/** The apps' timeline tints (`DayTimeline.tint`): a step in lightness from
    one phase to the next, darkening toward night in light mode and
    lightening toward it in dark mode. */
export const TINTS: Record<"light" | "dark", Record<DaylightPhase, string>> = {
  light: {
    day: "#ffffff",
    goldenHour: "#ffeed2",
    twilight: "#fbd8d4",
    night: "#c7d1e9",
  },
  dark: {
    day: "#0b111f",
    goldenHour: "#3b260d",
    twilight: "#523431",
    night: "#454e58",
  },
};

/** A moment as the gutter writes it: its reading, its flipside, and the
    clock. */
export interface Readout {
  reading: string;
  flipside: string | null;
  clock: string;
}

export function readout(
  instant: number,
  coordinates: HorizonCoordinates,
  timeZone: string,
): Readout | null {
  const at = new Date(instant);
  const reading = horizonTime(at, coordinates);
  if (!reading) return null;
  const flipside = horizonFlipside(at, coordinates);
  return {
    reading: `${reading.display} ${ABBREVIATIONS[reading.label]}`,
    flipside: flipside
      ? `${flipside.display} ${ABBREVIATIONS[flipside.label]}`
      : null,
    clock: clockTime(instant, timeZone),
  };
}
