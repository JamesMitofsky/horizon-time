/**
 * The other time zones the reader plans in — where the people they share
 * moments with keep their clocks — kept on their device, so the planner opens
 * with them each visit rather than asking for them again. Each is kept with
 * the place it was chosen at on the map, which its Horizon reading is taken
 * under and its link names, rounded as the planner's own place is
 * (lib/coordinates).
 *
 * On the device only, in `localStorage`, and never sent anywhere but in a
 * link the reader shares themselves. Storage that is missing, full, or
 * refused (a private window, say) keeps nothing, and the planner opens with
 * no other zones, as on a first visit.
 */
import type { HorizonCoordinates } from "@horizon-time/core";
import { canonicalTimeZone } from "./zoned-time";

const KEY = "horizon-time:time-zones";

export interface KeptZone {
  /** The IANA name, as this runtime spells it (`canonicalTimeZone`). */
  zone: string;
  /** Where it was chosen, or null for a zone kept by name alone, as the
      first version of this list kept them: the planner places those itself
      once its map is built. */
  place: HorizonCoordinates | null;
}

/** The zones a previous visit kept, in the order they were added. */
export function keptTimeZones(): KeptZone[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    /* Whatever is in storage is only what this module wrote, unless something
       else on the origin wrote it, so it is checked rather than trusted — and
       a zone this runtime no longer knows is dropped rather than shown. */
    if (!Array.isArray(value)) return [];
    const kept: KeptZone[] = [];
    for (const entry of value) {
      const parsed = parse(entry);
      if (parsed && !kept.some(({ zone }) => zone === parsed.zone))
        kept.push(parsed);
    }
    return kept;
  } catch {
    return [];
  }
}

/** Keeps `zones` as the reader's other zones, replacing what was kept. */
export function keepTimeZones(zones: readonly KeptZone[]) {
  try {
    if (zones.length)
      localStorage.setItem(
        KEY,
        JSON.stringify(zones.map(({ zone, place }) => ({ zone, ...place }))),
      );
    else localStorage.removeItem(KEY);
  } catch {
    /* Nothing kept; the next visit opens with no other zones. */
  }
}

function parse(entry: unknown): KeptZone | null {
  if (typeof entry === "string") {
    const zone = canonicalTimeZone(entry);
    return zone ? { zone, place: null } : null;
  }
  if (typeof entry !== "object" || entry === null) return null;
  const { zone, latitude, longitude } = entry as Record<string, unknown>;
  const name = typeof zone === "string" ? canonicalTimeZone(zone) : null;
  if (!name) return null;
  const placed =
    typeof latitude === "number" &&
    Math.abs(latitude) <= 90 &&
    typeof longitude === "number" &&
    Math.abs(longitude) <= 180;
  return { zone: name, place: placed ? { latitude, longitude } : null };
}
