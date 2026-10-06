/**
 * Calendar dates in the browser's own zone, written as `YYYY-MM-DD` — the
 * form a date input's value takes, and the one the planner and its calendar
 * pass between them. One reading and one writing of it, so the two sides
 * can't drift apart on an edge like a year under 1000.
 */

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** A date's local calendar day, as `YYYY-MM-DD`. */
export const toLocalDateValue = (d: Date) =>
  `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Local midnight at the start of a `YYYY-MM-DD` day, or null if the value
    isn't one. */
export function parseLocalDate(value: string): Date | null {
  const match = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(value);
  return match ? new Date(+match[1], +match[2] - 1, +match[3]) : null;
}

/** Local midnight `n` calendar days from `d`'s day. Goes through the Date
    constructor's field overflow rather than adding milliseconds, so a 23- or
    25-hour day can't skip or repeat a date. */
export const addLocalDays = (d: Date, n: number) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
