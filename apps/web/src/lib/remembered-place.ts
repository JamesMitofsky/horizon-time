/**
 * What the site keeps of where the reader is, on their device, for the next
 * visit. Two things, kept apart because they mean different things:
 *
 * The place the reader was last located at, by the device or by their IP,
 * so the next visit can guess their sky from it before anything is fetched
 * (sky-guess.ts) rather than from their clock alone — a guess at the sky
 * over where they were, which is where they nearly always still are. Kept
 * with the zone's standard offset at the time (standard-offset.ts), and
 * trusted only while the device's zone still has that offset: a reader who
 * has since travelled across a zone has their clock, not a stale place, to
 * guess from.
 *
 * And the reader's own say that the site may use their device's location,
 * kept as the last place the device gave (viewer-location.svelte.ts opens on
 * it). The browser's grant can't stand for it alone: Safari's, for one,
 * lapses after a day unless the reader has set the site to Allow in its
 * settings, and the reader would be asked all over again for something they
 * already said yes to. Forgotten, along with the other, once the reader
 * refuses the site the device's location in the browser: they have taken
 * their say back, and the site lets go of what it had.
 *
 * On the device only, in `localStorage`, and never sent anywhere: the
 * coordinates are the ones the site already holds for its readings and puts
 * into a shared link, rounded to about a kilometre (lib/coordinates), and
 * clearing the site's data clears them. A shared link's place is the
 * sender's and is never kept. Storage that is missing, full, or refused (a
 * private window, say) is a guess not made, and the reader asked as before.
 */
import type { HorizonCoordinates } from "@horizon-time/core";
import { standardOffset } from "./standard-offset";

const PLACE_KEY = "horizon-time:place";
const DEVICE_PLACE_KEY = "horizon-time:device-place";

interface Kept extends HorizonCoordinates {
  /** The device's zone's standard offset when the place was kept. */
  offset: number;
}

/** Keeps `place` as where the reader was last located, and, where it is the
    device's own (`source`), as the place the device gave. */
export function rememberPlace(
  place: HorizonCoordinates,
  source: "device" | "approximate",
  now = new Date(),
) {
  const kept: Kept = {
    latitude: place.latitude,
    longitude: place.longitude,
    offset: standardOffset(now),
  };
  try {
    localStorage.setItem(PLACE_KEY, JSON.stringify(kept));
    if (source === "device")
      localStorage.setItem(DEVICE_PLACE_KEY, JSON.stringify(kept));
  } catch {
    /* Nothing kept; the next visit guesses from the clock and asks as
       before. */
  }
}

/** Lets go of both, as when the reader refuses the site the device's
    location. */
export function forgetPlace() {
  try {
    localStorage.removeItem(PLACE_KEY);
    localStorage.removeItem(DEVICE_PLACE_KEY);
  } catch {
    /* Nothing was kept. */
  }
}

/** Where the reader was last located, where a previous visit kept it and
    the device's zone is still the one it was kept in. */
export function rememberedPlace(now = new Date()): HorizonCoordinates | null {
  const kept = read(PLACE_KEY);
  if (!kept || kept.offset !== standardOffset(now)) return null;
  return { latitude: kept.latitude, longitude: kept.longitude };
}

/** The place the reader's device last gave, to open on without asking. Not
    held to the zone it was kept in: it is the reader's own standing answer,
    and a fresh fix replaces it wherever one can be had. */
export function rememberedDevicePlace(): HorizonCoordinates | null {
  const kept = read(DEVICE_PLACE_KEY);
  return kept && { latitude: kept.latitude, longitude: kept.longitude };
}

/* Whatever is in storage is only what this module wrote, unless something
   else on the origin wrote it, so it is checked rather than trusted. */
function read(key: string): Kept | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    return isKept(value) ? value : null;
  } catch {
    return null;
  }
}

function isKept(value: unknown): value is Kept {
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
