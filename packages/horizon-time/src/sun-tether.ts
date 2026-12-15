/**
 * Keeping an event to the sun rather than the clock: where in a sun cycle it
 * sits, so the same place can be found again on another date. Calendars only
 * store clock times, so an app resolves an anchor into one for each date.
 *
 * This is the specification for `SunTether.swift` in the iOS kit, which came
 * first and which `fixtures/sun-tether.json` now holds to it. Anchors
 * serialise to the same JSON as Swift's `Codable` gives them, so either side
 * can read what the other wrote:
 *
 *     {"tether":"reading","position":{"offset":{"mark":"sunset","seconds":-3600}}}
 *     {"tether":"daylightFraction","position":{"fraction":{"daytime":true,"value":0.5}}}
 *
 * Instants are Unix milliseconds throughout, as fractional as the arithmetic
 * makes them (solar noon falls on a half millisecond as often as not), and
 * only an anchor's resolution is rounded, to a whole second, since calendars
 * keep no finer.
 */
import {
  sunCycleOn,
  type CalendarDate,
  type HorizonCoordinates,
  type HorizonLabel,
  type SunCycle,
} from "./horizon-time.ts";

const SECOND_MS = 1000;
const DAY_MS = 24 * 60 * 60 * SECOND_MS;

/** The points of a sun cycle a time can be counted from, in the order a cycle
    reaches them, which is also the order ties are settled in. */
export const SUN_MARKS = [
  "sunrise",
  "solarNoon",
  "sunset",
  "solarMidnight",
  "nextSunrise",
] as const;
export type SunMark = (typeof SUN_MARKS)[number];

/** What a person chooses to hold still from one date to another. */
export const SUN_TETHERS = [
  "nearestMark",
  "daylightFraction",
  "reading",
] as const;
export type SunTether = (typeof SUN_TETHERS)[number];

/** The marks a reading counts from: Horizon Time names only crossings. */
/** A non-empty list of marks, so there is always one to be nearest. */
export type Marks = readonly [SunMark, ...SunMark[]];

const CROSSING_MARKS: Marks = ["sunrise", "sunset", "nextSunrise"];

/** The halfway point of the daytime. Not the sun's transit, which suncalc
    knows: the middle of the daylight Horizon Time measures, so a tether to it
    is the same share of the way through the day on every date. */
export const midday = ({ sunrise, sunset }: SunCycle) =>
  sunrise.getTime() + (sunset.getTime() - sunrise.getTime()) / 2;

/** Where `mark` falls in `cycle`, in Unix milliseconds. */
export function markInstant(mark: SunMark, cycle: SunCycle): number {
  switch (mark) {
    case "sunrise":
      return cycle.sunrise.getTime();
    case "solarNoon":
      return midday(cycle);
    case "sunset":
      return cycle.sunset.getTime();
    case "solarMidnight":
      return (
        cycle.sunset.getTime() +
        (cycle.nextSunrise.getTime() - cycle.sunset.getTime()) / 2
      );
    case "nextSunrise":
      return cycle.nextSunrise.getTime();
  }
}

/** The one of `marks` closest to `instant`; the first listed of two as close. */
export function nearestMark(
  instant: number,
  cycle: SunCycle,
  marks: Marks = SUN_MARKS,
): SunMark {
  const [first, ...rest] = marks;
  let best = first;
  for (const mark of rest)
    if (
      Math.abs(markInstant(mark, cycle) - instant) <
      Math.abs(markInstant(best, cycle) - instant)
    )
      best = mark;
  return best;
}

/** The calendar date, at this longitude, that `instant` falls on. */
function solarDateOf(instant: number, longitude: number): CalendarDate {
  const shifted = new Date(instant + (longitude / 15) * 60 * 60 * SECOND_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

const addDays = ({ year, month, day }: CalendarDate, days: number) => {
  const shifted = new Date(Date.UTC(year, month - 1, day) + days * DAY_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
};

/**
 * The sun cycle holding `instant`, from its sunrise up to the next, or null
 * where none does, as in polar day or night. Before a date's sunrise, an
 * instant is in the previous date's night.
 */
export function sunCycleContaining(
  instant: number,
  coordinates: HorizonCoordinates,
): SunCycle | null {
  const solarDate = solarDateOf(instant, coordinates.longitude);
  for (const offset of [0, -1, 1]) {
    const cycle = sunCycleOn(addDays(solarDate, offset), coordinates);
    if (
      cycle &&
      cycle.sunrise.getTime() <= instant &&
      instant < cycle.nextSunrise.getTime()
    )
      return cycle;
  }
  return null;
}

/** The daytime or nighttime `instant` falls in, and how far through it,
    0–1. An instant at sunset starts the night. */
export function sunPhase(cycle: SunCycle, instant: number) {
  const daytime = instant < cycle.sunset.getTime();
  const start = daytime ? cycle.sunrise.getTime() : cycle.sunset.getTime();
  const end = daytime ? cycle.sunset.getTime() : cycle.nextSunrise.getTime();
  return {
    daytime,
    progress: Math.min(Math.max((instant - start) / (end - start), 0), 1),
  };
}

/** Swift's `rounded()`: halves away from zero, where `Math.round` takes them
    up. A capture a half second before a mark must round the same way in
    both. */
const roundHalfAway = (value: number) =>
  Math.sign(value) * Math.round(Math.abs(value));

/** Rounds to a whole second away from the mark counted from, so a count that
    reads whole minutes still reads them. */
const wholeSecond = (instant: number, awayFrom: number) =>
  (awayFrom >= 0
    ? Math.ceil(instant / SECOND_MS)
    : Math.floor(instant / SECOND_MS)) * SECOND_MS;

export type SunAnchorPosition =
  /** `seconds` after the mark, or before it where negative. */
  | { offset: { mark: SunMark; seconds: number } }
  /** `value`, 0–1, of the way through the daytime or the nighttime. */
  | { fraction: { daytime: boolean; value: number } };

/** A place in a sun cycle, which every date's cycle has its own instant for. */
export interface SunAnchor {
  tether: SunTether;
  position: SunAnchorPosition;
}

const isObject = (value: unknown): value is Partial<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

const isOneOf = <T extends string>(
  options: readonly T[],
  value: unknown,
): value is T => options.some((option) => option === value);

/** `value` as an anchor, if it is one, from anywhere untyped: an anchor as
    JSON, stored by this or another implementation. Null for anything that
    isn't, rather than an anchor whose instants would come out NaN. */
export function parseSunAnchor(value: unknown): SunAnchor | null {
  if (!isObject(value) || !isOneOf(SUN_TETHERS, value.tether)) return null;
  const { tether, position } = value;
  if (!isObject(position)) return null;
  const { offset, fraction } = position;
  if (isObject(offset)) {
    const { mark, seconds } = offset;
    return isOneOf(SUN_MARKS, mark) &&
      typeof seconds === "number" &&
      Number.isFinite(seconds)
      ? { tether, position: { offset: { mark, seconds } } }
      : null;
  }
  if (isObject(fraction)) {
    const { daytime, value: share } = fraction;
    return typeof daytime === "boolean" &&
      typeof share === "number" &&
      share >= 0 &&
      share <= 1
      ? { tether, position: { fraction: { daytime, value: share } } }
      : null;
  }
  return null;
}

/**
 * Where `instant` sits in its cycle, held as `tether` says, with the date of
 * that cycle. Null where the sun doesn't cross the horizon around it.
 *
 * `nearestMark` counts from whichever of sunrise, solar noon, sunset and
 * solar midnight is closest; `reading` only from a crossing, so it holds a
 * Horizon Time reading; `daylightFraction` holds the share of the daytime or
 * nighttime gone by.
 */
export function captureAnchor(
  instant: number,
  tether: SunTether,
  coordinates: HorizonCoordinates,
): { anchor: SunAnchor; date: CalendarDate } | null {
  const cycle = sunCycleContaining(instant, coordinates);
  if (!cycle) return null;
  const offset = (marks: Marks): SunAnchorPosition => {
    const mark = nearestMark(instant, cycle, marks);
    return {
      offset: {
        mark,
        seconds: roundHalfAway(
          (instant - markInstant(mark, cycle)) / SECOND_MS,
        ),
      },
    };
  };
  let position: SunAnchorPosition;
  switch (tether) {
    case "nearestMark":
      position = offset(SUN_MARKS);
      break;
    case "reading":
      position = offset(CROSSING_MARKS);
      break;
    case "daylightFraction": {
      const { daytime, progress } = sunPhase(cycle, instant);
      position = { fraction: { daytime, value: progress } };
      break;
    }
  }
  return { anchor: { tether, position }, date: cycle.date };
}

/** The instant `anchor` falls on in `date`'s cycle, to a whole second, or
    null where that date has no cycle. */
export function anchorInstant(
  { position }: SunAnchor,
  date: CalendarDate,
  coordinates: HorizonCoordinates,
): number | null {
  const cycle = sunCycleOn(date, coordinates);
  if (!cycle) return null;
  if ("offset" in position) {
    const { mark, seconds } = position.offset;
    return wholeSecond(markInstant(mark, cycle) + seconds * SECOND_MS, seconds);
  }
  const { daytime, value } = position.fraction;
  const start = daytime ? cycle.sunrise.getTime() : cycle.sunset.getTime();
  const end = daytime ? cycle.sunset.getTime() : cycle.nextSunrise.getTime();
  return wholeSecond(start + (end - start) * value, 1);
}

/** The Horizon Time label of a count `seconds` from a crossing mark. */
export function anchorLabel(mark: SunMark, seconds: number): HorizonLabel {
  const sunset = mark === "sunset";
  return seconds >= 0
    ? sunset
      ? "pastset"
      : "pastrise"
    : sunset
      ? "tilset"
      : "tilrise";
}

/** Where a new event lands: quarter hours of Horizon Time rather than of the
    clock, counted from the nearest mark, so solar noon, sunrise and sunset
    can each be placed exactly. */
export const SNAP_STEP_MS = 15 * 60 * SECOND_MS;

/** The snap point nearest `instant`; the clock's quarter hour where the sun
    doesn't cross the horizon. */
export function snapToSun(
  instant: number,
  coordinates: HorizonCoordinates,
): number {
  const cycle = sunCycleContaining(instant, coordinates);
  if (!cycle) return roundHalfAway(instant / SNAP_STEP_MS) * SNAP_STEP_MS;
  const mark = markInstant(nearestMark(instant, cycle), cycle);
  const offset = roundHalfAway((instant - mark) / SNAP_STEP_MS) * SNAP_STEP_MS;
  return wholeSecond(mark + offset, offset);
}

/** A `duration`-long span starting at the snap point nearest `instant`,
    moved by whole steps to stay inside `[start, end)` where it fits. */
export function snapSpan(
  instant: number,
  duration: number,
  extent: { start: number; end: number },
  coordinates: HorizonCoordinates,
): { start: number; end: number } {
  let start = snapToSun(instant, coordinates);
  while (start < extent.start) start += SNAP_STEP_MS;
  while (start + duration > extent.end && start - SNAP_STEP_MS >= extent.start)
    start -= SNAP_STEP_MS;
  return { start, end: start + duration };
}
