/**
 * The other places the reader plans in — the cities the people they share
 * moments with live in — kept on their device, so the planner opens with
 * them each visit rather than asking for them again. Each is kept with its
 * zone, its place, which its Horizon reading is taken under, rounded as the
 * planner's own place is (lib/coordinates), and the city it was chosen as,
 * which names it. Two cities in one zone are two entries, since they share a
 * clock but not a sky.
 *
 * On the device only, in `localStorage`, and never sent anywhere. Storage
 * that is missing, full, or refused (a private window, say) keeps nothing,
 * and the planner opens with no other zones, as on a first visit.
 */
import type { HorizonCoordinates } from "@horizon-time/core";
import type { City } from "./city";
import { canonicalTimeZone } from "./zoned-time";

const KEY = "horizon-time:time-zones";

export interface KeptZone {
  /** The IANA name, as this runtime spells it (`canonicalTimeZone`). */
  zone: string;
  /** Where it was chosen, or null for a zone kept by name alone, as the
      first version of this list kept them: the planner places those itself
      once its cities have loaded. */
  place: HorizonCoordinates | null;
  /** The city it was chosen as, or null for one kept before cities were
      (chosen on the map the planner once had): the planner names those by the city they are in. */
  city: Pick<City, "name" | "country" | "region"> | null;
}

/** What tells one kept entry from another: its place, or for one kept by
    name alone, its zone. */
export const keptZoneKey = ({ zone, place }: KeptZone) =>
  place ? `${place.latitude},${place.longitude}` : zone;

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
      if (
        parsed &&
        !kept.some((other) => keptZoneKey(other) === keptZoneKey(parsed))
      )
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
        JSON.stringify(
          zones.map(({ zone, place, city }) => ({ zone, ...place, ...city })),
        ),
      );
    else localStorage.removeItem(KEY);
  } catch {
    /* Nothing kept; the next visit opens with no other zones. */
  }
}

function parse(entry: unknown): KeptZone | null {
  if (typeof entry === "string") {
    const zone = canonicalTimeZone(entry);
    return zone ? { zone, place: null, city: null } : null;
  }
  if (typeof entry !== "object" || entry === null) return null;
  const { zone, latitude, longitude, name, country, region } = entry as Record<
    string,
    unknown
  >;
  const canonical = typeof zone === "string" ? canonicalTimeZone(zone) : null;
  if (!canonical) return null;
  const placed =
    typeof latitude === "number" &&
    Math.abs(latitude) <= 90 &&
    typeof longitude === "number" &&
    Math.abs(longitude) <= 180;
  const named =
    typeof name === "string" &&
    name !== "" &&
    typeof country === "string" &&
    /^[A-Z]{2}$/.test(country) &&
    typeof region === "string";
  return {
    zone: canonical,
    place: placed ? { latitude, longitude } : null,
    city: named ? { name, country, region } : null,
  };
}
