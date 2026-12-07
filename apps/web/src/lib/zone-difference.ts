/**
 * How one zone's date stands against another's, in words a reader would say
 * beside the time: `+1 day`.
 */

const DAY_MS = 86_400_000;

/** How many days one calendar date is from another, as said beside a time:
    `+1 day`, `−2 days`, or null on the same date. Both are `YYYY-MM-DD`, so
    read as UTC they differ by whole days. */
export function dayShift(date: string, from: string): string | null {
  const days = Math.round((Date.parse(date) - Date.parse(from)) / DAY_MS);
  if (!days) return null;
  const count = Math.abs(days);
  return `${days > 0 ? "+" : "−"}${count} day${count === 1 ? "" : "s"}`;
}
