import type { Cafe } from "./types";

/**
 * Lifted from the coffee tracker
 * (packages/domain/src/data/local-cafes/cafe-links.ts) — the one of its two
 * exports the popup's actions row uses. The other builds the Google place-page
 * link for a photos jump, which the guide popup does not have.
 */
export function directionsUrl(c: Cafe): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lng}&destination_place_id=${c.place_id}`;
}
