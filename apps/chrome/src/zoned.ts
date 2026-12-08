/**
 * Wall-clock time in a named time zone, which is what Google Calendar lays
 * its grid out by: every row is an hour on the clock, so on a day daylight
 * saving shortens or lengthens, an instant's height is still its clock time,
 * not the hours elapsed since midnight.
 */
import type { CalendarDate } from "@horizon-time/core";

export interface WallClock {
  date: CalendarDate;
  /** Hours since the date's midnight on the clock, fractional: 13.5 is 1:30 pm. */
  hours: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** One formatter per zone: building them is far slower than using them. */
const partsFormatter = (timeZone: string) => {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      // h23, not hour12: false, which some engines still render as `24` at
      // midnight.
      hourCycle: "h23",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
};

/** The date and clock time `instant` reads in `timeZone`. */
export function wallClock(instant: number, timeZone: string): WallClock {
  const parts: Record<string, number> = {};
  for (const { type, value } of partsFormatter(timeZone).formatToParts(instant))
    if (type !== "literal") parts[type] = Number(value);
  // Intl has no milliseconds part here, so they're taken from the instant:
  // no zone in use is offset by a fraction of a second.
  const ms = ((instant % 1000) + 1000) % 1000;
  return {
    date: { year: parts.year, month: parts.month, day: parts.day },
    hours:
      parts.hour + parts.minute / 60 + parts.second / 3600 + ms / 3_600_000,
  };
}

export const sameDate = (a: CalendarDate, b: CalendarDate) =>
  a.year === b.year && a.month === b.month && a.day === b.day;

export const addDays = (date: CalendarDate, days: number): CalendarDate => {
  const shifted = new Date(
    Date.UTC(date.year, date.month - 1, date.day + days),
  );
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
};

/** The zone the browser keeps, which Calendar uses unless told otherwise. */
export const browserTimeZone = () =>
  Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Whether `timeZone` is one this browser can format in. */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

const clockFormatters = new Map<string, Intl.DateTimeFormat>();

/** A clock time in `timeZone`, the way the reader's locale writes one:
    `8:21 AM`, or `08:21`. */
export function clockTime(instant: number, timeZone: string): string {
  let formatter = clockFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(undefined, {
      timeZone,
      hour: "numeric",
      minute: "2-digit",
    });
    clockFormatters.set(timeZone, formatter);
  }
  return formatter.format(instant);
}
