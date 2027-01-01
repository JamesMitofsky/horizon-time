/**
 * Calendar's own now line, as a check on the zone the extension draws in.
 * Calendar lays its grid out in its primary zone, which its settings can set
 * apart from the computer's, and the extension can't read that setting. But
 * the line Calendar draws across today at the current time says what its
 * clock reads now, so where it disagrees with the zone the extension
 * assumes, the extension draws nothing rather than a column that's off by
 * the difference.
 *
 * The line is found by what it looks like, as nothing else about it is
 * documented: a red rule no more than a few pixels tall, across most of a
 * day column. Where there's none (a week without today), nothing is checked.
 */
import type { CalendarDate } from "@horizon-time/core";
import { instantAt } from "./zoned.ts";

/** How far Calendar's clock can be from the one assumed and still agree: the
    line moves once a minute and is a few pixels thick, and no two zones in
    use are closer than a quarter hour apart. */
export const AGREEMENT_MS = 10 * 60_000;

/** The tallest a rule can be and count as the line, in pixels. */
const THICKNESS = 4;

const isRed = (colour: string) => {
  const match = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(
    colour,
  );
  if (!match) return false;
  const [r, g, b, a = "1"] = match.slice(1);
  return (
    Number(a) > 0.5 && Number(r) > 170 && Number(g) < 120 && Number(b) < 120
  );
};

/** Where Calendar's now line crosses the grid: the column it's in and its
    height there, in pixels from the column's top. */
export function findNowLine(
  columns: HTMLElement[],
): { column: HTMLElement; y: number } | null {
  for (const column of columns) {
    const box = column.getBoundingClientRect();
    for (const el of column.querySelectorAll<HTMLElement>("*")) {
      const rect = el.getBoundingClientRect();
      if (
        rect.height > 0 &&
        rect.height <= THICKNESS &&
        rect.width >= box.width / 2 &&
        isRed(getComputedStyle(el).backgroundColor)
      )
        return { column, y: rect.top + rect.height / 2 - box.top };
    }
  }
  return null;
}

/**
 * What Calendar's line says about its clock: how many minutes ahead of UTC
 * Calendar's zone runs, to the quarter hour, from where the line sits on
 * `date`'s column, `hours` past its midnight.
 */
export function calendarOffsetMinutes(
  date: CalendarDate,
  hours: number,
  now: number,
): number {
  const asUTC =
    Date.UTC(date.year, date.month - 1, date.day) + hours * 3_600_000;
  return Math.round((asUTC - now) / (15 * 60_000)) * 15;
}

/** Whether a line at `hours` on `date` is where `timeZone`'s clock puts now. */
export function lineAgrees(
  date: CalendarDate,
  hours: number,
  timeZone: string,
  now: number,
): boolean {
  return Math.abs(instantAt(date, hours, timeZone) - now) <= AGREEMENT_MS;
}
