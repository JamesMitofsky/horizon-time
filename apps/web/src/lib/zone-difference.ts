/**
 * How one zone's clock stands against another's, in words a reader would say
 * beside the time: `+1 day`, `3 hours behind`.
 */
import { gmtOffsetMinutes } from "./zoned-time";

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

/** How far a zone's clock runs ahead of or behind another's at an instant —
    `3 hours behind New York`, `5 hours 30 minutes ahead of New York`, `same
    time as New York` — at the instant rather than once for the pair, since
    daylight saving moves each on its own date. `fromName` is how the other
    zone is named to the reader. */
export function clockDifference(
  instant: Date,
  zone: string,
  from: string,
  fromName: string,
): string {
  const minutes =
    gmtOffsetMinutes(instant, zone) - gmtOffsetMinutes(instant, from);
  if (!minutes) return `same time as ${fromName}`;
  const h = Math.floor(Math.abs(minutes) / 60);
  const m = Math.abs(minutes) % 60;
  const parts = [
    h ? `${h} hour${h === 1 ? "" : "s"}` : "",
    m ? `${m} minute${m === 1 ? "" : "s"}` : "",
  ].filter(Boolean);
  return `${parts.join(" ")} ${minutes > 0 ? "ahead of" : "behind"} ${fromName}`;
}
