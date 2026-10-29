/**
 * How long the sun is up at a place, and how that compares with somewhere
 * else: the planner sets each other zone's day beside its own, so a reader
 * sees at a glance that a moment falls on a longer or a shorter day there.
 * The length is sunrise to sunset, the daytime phase Horizon Time counts
 * pastrise and tilset across, so it is the sum of a daytime reading and its
 * flipside.
 */
import { sunCycleOn, type HorizonCoordinates } from "@horizon-time/core";

const MINUTE_MS = 60_000;

/** Milliseconds from sunrise to sunset on a `YYYY-MM-DD` date at a place, or
    null for a value that isn't a date, or where the sun doesn't both rise
    and set that day (above the polar circles, at times). */
export function daylightOn(
  date: string,
  place: HorizonCoordinates,
): number | null {
  const match = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const cycle = sunCycleOn(
    { year: +match[1], month: +match[2], day: +match[3] },
    place,
  );
  return cycle ? cycle.sunset.getTime() - cycle.sunrise.getTime() : null;
}

/** `10:28`: a length of daylight as hours and minutes, floored to the
    minute as Horizon readings are. */
export function daylightText(ms: number): string {
  const minutes = Math.floor(ms / MINUTE_MS);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

/** `11 min less daylight`, `1 h 4 min more daylight`, or `Same daylight`:
    `there`'s daylight against `home`'s. Told between the floored minutes
    `daylightText` shows, so the difference always matches the two lengths
    set beside it. The words carry the direction, as `past` and `til` do, so
    the number is unsigned. */
export function daylightDifferenceText(there: number, home: number): string {
  const minutes = Math.floor(there / MINUTE_MS) - Math.floor(home / MINUTE_MS);
  if (!minutes) return "Same daylight";
  const size = Math.abs(minutes);
  const hours = Math.floor(size / 60);
  const length = [hours && `${hours} h`, size % 60 && `${size % 60} min`]
    .filter(Boolean)
    .join(" ");
  return `${length} ${minutes > 0 ? "more" : "less"} daylight`;
}
