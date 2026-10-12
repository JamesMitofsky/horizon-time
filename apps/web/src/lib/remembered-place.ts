/**
 * The place the reader was last located at, kept on their device, so the next
 * visit can guess their sky from it before anything is fetched
 * (sky-guess.ts) rather than from their clock alone — a guess at the sky over
 * where they were, which is where they nearly always still are.
 *
 * Kept with the zone's standard offset at the time (standard-offset.ts), and
 * trusted only while the device's zone still has that offset: a reader who
 * has since travelled across a zone has their clock, not a stale place, to
 * guess from, and a place a zone or more away is a worse guess than the clock
 * once the reader has moved that far.
 *
 * On the device only, in `localStorage`, and never sent anywhere: the
 * coordinates are the ones the site already holds for its readings and puts
 * into a shared link, rounded to about a kilometre (lib/coordinates), and
 * clearing the site's data clears them. A shared link's place is the
 * sender's and is never remembered. Storage that is missing, full, or
 * refused (a private window, say) is a guess not made, nothing more.
 */
import type { HorizonCoordinates } from "@horizon-time/core";
import { standardOffset } from "./standard-offset";

const KEY = "horizon-time:place";

interface Remembered extends HorizonCoordinates {
  /** The device's zone's standard offset when the place was kept. */
  offset: number;
}

/** Keeps `place` as the reader's, for the next visit's guess. */
export function rememberPlace(place: HorizonCoordinates, now = new Date()) {
  const kept: Remembered = { ...place, offset: standardOffset(now) };
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    /* Nothing kept; the next visit guesses from the clock. */
  }
}

/** The place kept by a previous visit, where there is one and the device's
    zone is still the one it was kept in. */
export function rememberedPlace(now = new Date()): HorizonCoordinates | null {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!isRemembered(kept) || kept.offset !== standardOffset(now)) return null;
    return { latitude: kept.latitude, longitude: kept.longitude };
  } catch {
    return null;
  }
}

/* Whatever is in storage is only what this module wrote, unless something
   else on the origin wrote it, so it is checked rather than trusted. */
function isRemembered(value: unknown): value is Remembered {
  if (typeof value !== "object" || value === null) return false;
  const { latitude, longitude, offset } = value as Record<string, unknown>;
  return (
    typeof latitude === "number" &&
    Math.abs(latitude) <= 90 &&
    typeof longitude === "number" &&
    Math.abs(longitude) <= 180 &&
    typeof offset === "number" &&
    Number.isFinite(offset)
  );
}
