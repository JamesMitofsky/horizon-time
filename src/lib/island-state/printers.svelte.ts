import type maplibregl from "maplibre-gl";
import type { LngLat } from "@/lib/map";

/**
 * State shared between the printer map and its legend/campus controls.
 *
 * Split for the same reason as the bike-parking pair: the frame's pre-rendered
 * picture only lines up if the map is alone inside it, so the chrome sits
 * outside the frame and reaches the map through this module. See
 * `bike-parking.svelte.ts`.
 */

/** The campuses the jump buttons offer, and the view each opens. */
export const CAMPUSES = [
  { name: "Foggy Bottom Campus", lng: -77.047634, lat: 38.898899, zoom: 17 },
  { name: "Mount Vernon Campus", lng: -77.089538, lat: 38.917637, zoom: 18 },
] as const;

/** Categories whose buildings a general GW student may not be able to enter. */
export const RESTRICTED = ["Law, Medicine, & Public Health", "Residence Halls"];

class PrinterState {
  map = $state<maplibregl.Map | undefined>();
  /** Which campus button reads as active. Cleared once the visitor pans away. */
  activeCampus = $state<string>(CAMPUSES[0].name);
  /** Whether {@link RESTRICTED} categories are drawn at all. */
  showRestricted = $state(false);
  userLocation = $state<LngLat | null>(null);
  locationError = $state<string | null>(null);
  destination = $state<LngLat | null>(null);
  routing = $state(false);
}

export const printerState = new PrinterState();
