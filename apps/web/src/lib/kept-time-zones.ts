/**
 * The other time zones the reader plans in — where the people they share
 * moments with keep their clocks — kept on their device, so the planner opens
 * with them each visit rather than asking for them again.
 *
 * On the device only, in `localStorage`, and never sent anywhere but in a
 * link the reader shares themselves. Storage that is missing, full, or
 * refused (a private window, say) keeps nothing, and the planner opens with
 * no other zones, as on a first visit.
 */
import { canonicalTimeZone } from "./zoned-time";

const KEY = "horizon-time:time-zones";

/** The zones a previous visit kept, in the order they were added. */
export function keptTimeZones(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    /* Whatever is in storage is only what this module wrote, unless something
       else on the origin wrote it, so it is checked rather than trusted — and
       a zone this runtime no longer knows is dropped rather than shown. */
    if (!Array.isArray(value)) return [];
    const zones = value
      .filter((zone): zone is string => typeof zone === "string")
      .map(canonicalTimeZone)
      .filter((zone): zone is string => zone !== null);
    return [...new Set(zones)];
  } catch {
    return [];
  }
}

/** Keeps `zones` as the reader's other zones, replacing what was kept. */
export function keepTimeZones(zones: readonly string[]) {
  try {
    if (zones.length) localStorage.setItem(KEY, JSON.stringify(zones));
    else localStorage.removeItem(KEY);
  } catch {
    /* Nothing kept; the next visit opens with no other zones. */
  }
}
