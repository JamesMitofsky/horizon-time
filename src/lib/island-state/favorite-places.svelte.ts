import type maplibregl from "maplibre-gl";
import type { PublicPlace } from "@/lib/favorite-places";

/**
 * State shared between the favourite-places map and the filter/list island
 * below it.
 *
 * Split for the same reason as the other two map pairs — see
 * `bike-parking.svelte.ts`. This one has an extra job: it is also where the
 * place data lands. Astro hands the array to the map island (the first of the
 * two in the DOM) and the list reads it back out of here, so the JSON is
 * serialised into the page once rather than once per island.
 */
class FavoritePlacesState {
  /**
   * The live map, for `flyTo` from the list and for framing the filtered set.
   *
   * Declared here, and as `$state`, because `<MapView bind:map={s.map}>` is a
   * two-way binding *through* two `$bindable` props: MapLibre writes the map up
   * the chain and then reads it back down through this expression. Bound to a
   * plain property the read is untracked, so the library's own `{#if map}` never
   * re-evaluates — no controls, no attribution, and none of the children that
   * put the pins on the map are ever mounted. Svelte says so at runtime
   * (`binding_property_non_reactive`), and it is a warning for a failure that
   * looks like a working, empty basemap.
   */
  map = $state<maplibregl.Map | undefined>();
  places = $state<PublicPlace[]>([]);
  /** ISO country code, or "" for every country. */
  country = $state("");
  /** City name, or "" for every city in {@link country}. */
  city = $state("");
  /** A category name, or "All". */
  category = $state("All");
  visit = $state<"visited" | "unvisited" | "all">("visited");
}

export const favoritePlacesState = new FavoritePlacesState();
