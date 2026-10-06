import type { ImageMetadata } from "astro";
import type { CafeHours, DayKey, WifiPolicy } from "./hours";

/**
 * The part of the tracker's `Cafe` the popup actually reads
 * (packages/domain/src/data/local-cafes/types.ts holds the full type: a cafe
 * location merged with its brand and city, some thirty fields).
 *
 * Narrowed rather than copied whole because the rest of that type exists to
 * serve surfaces that didn't come over — ratings, roaster directories, menu
 * prices, marker logos. What's left is what a popup needs to name a place, say
 * whether it's open, and point at it.
 */
export type Cafe = {
  name: string;
  /**
   * Short label telling apart multiple locations of the same brand (e.g. a
   * cross-street). Absent for a brand's only location — with nothing to
   * disambiguate, no label is rendered.
   */
  differentiatingLabelWhenMultipleCafes?: string;
  /** Open hours, one entry per weekday: `"7:30am-3:00pm"`, or null when closed. */
  hours: CafeHours;
  wifi: WifiPolicy;
  notes: string;
  lat: number;
  lng: number;
  place_id: string;
  /**
   * The brand's logo, drawn inside the map pin. A module import rather than a
   * path under /public — see ./cafes.
   *
   * Brand-level in the tracker, merged onto the café by `resolveCafe`; merged
   * ahead of time here, which is why it sits on this type rather than beside a
   * brand catalog that did not come over.
   */
  logo: ImageMetadata;
  /** Background of the circular logo marker. Defaults to white in the pin. */
  bg_color?: string;
  /** Stacking band for the marker. Higher sits above its neighbours. */
  zIndex?: number;
};

/**
 * The day + minute a time-aware surface is showing, without the slider's
 * liveness flag.
 *
 * The scrubber's own `Selected` (see ./time-selection) is this plus `live`, and
 * every consumer here takes the wider one structurally — the popup and the pin
 * ring need a day and a minute, not whether the dial is still following the
 * clock.
 */
export type TimePoint = { day: DayKey; minutes: number };
