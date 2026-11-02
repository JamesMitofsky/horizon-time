/**
 * How long the sun is up at a place, and how that compares with another: the
 * planner sets each city's day beside its own, so a reader sees at a glance
 * that a moment falls on a longer or a shorter day there. The length is
 * sunrise to sunset, the daytime phase Horizon Time counts pastrise and
 * tilset across, so it is the sum of a daytime reading and its counterpart.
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

/** How one place's daylight stands against another's, said as the clocks'
    difference beside it is (lib/zone-difference): `14 minutes more daylight
    than Washington`, `1 hour 3 minutes less daylight than Washington`, `same
    daylight as Washington`. Told in whole minutes, each length floored as
    Horizon readings are. `fromName` is how the other place is named to the
    reader. */
export function daylightDifference(
  there: number,
  home: number,
  fromName: string,
): string {
  const minutes = Math.floor(there / MINUTE_MS) - Math.floor(home / MINUTE_MS);
  if (!minutes) return `same daylight as ${fromName}`;
  const h = Math.floor(Math.abs(minutes) / 60);
  const m = Math.abs(minutes) % 60;
  const parts = [
    h ? `${h} hour${h === 1 ? "" : "s"}` : "",
    m ? `${m} minute${m === 1 ? "" : "s"}` : "",
  ].filter(Boolean);
  return `${parts.join(" ")} ${minutes > 0 ? "more" : "less"} daylight than ${fromName}`;
}
