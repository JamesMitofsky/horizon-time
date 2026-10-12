/**
 * The browser's zone's standard offset: minutes west of UTC, as
 * `getTimezoneOffset` counts them, with daylight saving left out. A zone's
 * clocks keep the sun near the meridian of its standard offset; DST moves
 * them an hour off it for half the year. So the offset is read in January
 * and July, and the one nearer UTC is the hour DST adds, which is dropped —
 * in either hemisphere, since DST only ever moves clocks toward UTC's east.
 *
 * Browser-only, as the zone it reads is the browser's.
 */
export function standardOffset(now: Date): number {
  const year = now.getFullYear();
  return Math.max(
    new Date(year, 0, 1).getTimezoneOffset(),
    new Date(year, 6, 1).getTimezoneOffset(),
  );
}
