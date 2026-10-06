import type maplibregl from "maplibre-gl";
import type { BikeParking } from "@/lib/bike-parking";
import type { LngLat } from "@/lib/map";

/**
 * State shared between the bike-parking map and its controls.
 *
 * The two are separate islands because `MapFrame.astro` server-renders a picture
 * of the map's opening view in the exact rectangle the map will occupy, which
 * only works if the thing inside that rectangle is *only* the map. The buttons
 * that fly the camera and clear the route therefore live outside the frame — and
 * a module-level rune store is how they reach across, since Astro gives two
 * islands no common component ancestor to thread props through.
 *
 * A singleton is safe here because a page holds at most one of these maps: it is
 * mounted from one MDX post.
 */
class BikeParkingState {
  /** The live map, so the controls can `flyTo` without owning it. */
  map = $state<maplibregl.Map | undefined>();
  /** Everything Overpass returned, for the map's layer and the CSV export. */
  items = $state<BikeParking[]>([]);
  loading = $state(true);
  loadError = $state<string | null>(null);
  /** Last position `GeolocateControl` resolved — the origin for directions. */
  userLocation = $state<LngLat | null>(null);
  locationError = $state<string | null>(null);
  /** The rack the visitor asked for directions to, or null for no route. */
  destination = $state<LngLat | null>(null);
  routing = $state(false);
}

export const bikeParkingState = new BikeParkingState();
