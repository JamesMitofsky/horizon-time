/**
 * The zone in force at a place, looked up from its coordinates where the code
 * runs: in the browser, so a device's location never leaves it, and on the
 * server, for a reading taken where a request came from.
 */
import tzLookup from "@photostructure/tz-lookup";
import { isTimeZone } from "@/lib/horizon-moment";

/** The zone at a place, or null for a name this runtime's `Intl` doesn't
    know, which an older one may not. */
export function timeZoneAt(latitude: number, longitude: number): string | null {
  try {
    const zone = tzLookup(latitude, longitude);
    return isTimeZone(zone) ? zone : null;
  } catch {
    return null;
  }
}
