<script lang="ts">
  import { onMount } from "svelte";
  import maplibregl from "maplibre-gl";
  import { Popup } from "svelte-maplibre-gl";
  import MapView from "@/components/islands/MapView.svelte";
  import MapClusterMarkers from "@/components/islands/MapClusterMarkers.svelte";
  import MapPin from "@/components/islands/MapPin.svelte";
  import type { PublicPlace } from "@/lib/favorite-places";
  import { enqueueGeocode } from "@/lib/geocode";
  import { viewForViewport } from "@/lib/basemap/frames";
  import { favoritePlacesState as s } from "@/lib/island-state/favorite-places.svelte";

  // The map, and only the map. The filters that drive it and the list beneath it
  // are a sibling island — see `FavoritePlacesList.svelte`.
  //
  // This island is also where the place data enters the page: Astro hands it here
  // (this is the first of the two islands in the DOM) and it publishes into the
  // shared store, so the JSON is serialised into the HTML once rather than twice.
  let { places }: { places: PublicPlace[] } = $props();
  s.places = places;

  // Unlike the two DC maps this one has no pre-rendered picture to match — it
  // fits itself to whatever survives the filters — so this is only the view it
  // holds until the first fit lands.
  const { center, zoom } = viewForViewport("favorite-places");
  const FOCUS_ZOOM = 14;

  // Zoomed out, a city's worth of pins is one overlapping smudge that hides both
  // its own count and the map under it, so up to this zoom they collapse into a
  // numbered bubble per group.
  //
  // Derived from `FOCUS_ZOOM` rather than picked: a place is only ever selected
  // by clicking its own pin, and clicking one focuses the map here. Ending the
  // clustering one zoom below that means the focused place — and everything near
  // enough to have been grouped with it — is always a pin by the time the map
  // arrives, so nothing can be selected and then swallowed by a bubble.
  const CLUSTER_MAX_ZOOM = FOCUS_ZOOM - 1;
  // Screen pixels, not metres: what should group is what would overlap, and that
  // is a question about the screen. A little wider than the widest pin.
  const CLUSTER_RADIUS = 45;

  let selectedName = $state<string | null>(null);
  let geocoded = $state<
    Record<string, { lat: number; lng: number } | null | undefined>
  >({});

  function resolvePosition(place: PublicPlace): [number, number] | null {
    if (place.address) {
      const g = geocoded[place.name];
      if (g) return [g.lng, g.lat];
      if (place.latitude !== undefined && place.longitude !== undefined)
        return [place.longitude, place.latitude];
      return null;
    }
    if (place.latitude !== undefined && place.longitude !== undefined)
      return [place.longitude, place.latitude];
    return null;
  }

  const placesWithLocation = $derived.by(() =>
    s.places.filter((p) => {
      const hasAddress = !!p.address;
      const hasCoords = p.latitude !== undefined && p.longitude !== undefined;
      if (!hasAddress && !hasCoords) return false;
      if (s.country !== "" && p.country !== s.country) return false;
      if (s.city !== "" && p.city !== s.city) return false;
      if (s.category !== "All" && !p.categories.includes(s.category))
        return false;
      const isVisited = p.visits && p.visits !== "0";
      if (s.visit === "visited" && !isVisited) return false;
      if (s.visit === "unvisited" && isVisited) return false;
      return true;
    }),
  );

  const resolvedPlaces = $derived.by(() =>
    placesWithLocation
      .map((p) => ({ place: p, position: resolvePosition(p) }))
      .filter(
        (x): x is { place: PublicPlace; position: [number, number] } =>
          x.position !== null,
      ),
  );

  const placeByName = $derived(
    new Map(resolvedPlaces.map(({ place }) => [place.name, place])),
  );
  const selected = $derived(
    selectedName ? placeByName.get(selectedName) : undefined,
  );

  type PinProps = { placeName: string; category: string; sortKey: number };

  const features = $derived(
    resolvedPlaces.map(({ place, position }) => {
      const isBackground = place.priority !== undefined && place.priority < 0;
      return {
        type: "Feature" as const,
        // The name keys the marker's transitions, so it has to be the same
        // string for the same place across a re-cluster.
        id: place.name,
        geometry: { type: "Point" as const, coordinates: position },
        properties: {
          placeName: place.name,
          category: place.categories[0] || "Museum",
          sortKey: -position[1] - (isBackground ? 1e6 : 0),
        },
      };
    }),
  );

  function fitToPlaces(animate: boolean) {
    if (!s.map || features.length === 0) return;
    const bounds = new maplibregl.LngLatBounds();
    for (const f of features) bounds.extend(f.geometry.coordinates);
    s.map.fitBounds(bounds, {
      padding: features.length === 1 ? 80 : 40,
      maxZoom: FOCUS_ZOOM,
      duration: animate ? 800 : 0,
    });
  }

  onMount(() => {
    for (const place of s.places) {
      if (!place.address) continue;
      enqueueGeocode(place.address, (result) => {
        geocoded = { ...geocoded, [place.name]: result };
      });
    }
  });

  // Frame the initial set once the map exists, then re-frame on filter change.
  let firstFit = true;
  $effect(() => {
    void [s.country, s.city, s.category, s.visit];
    if (!s.map) return;
    fitToPlaces(!firstFit);
    firstFit = false;
  });
</script>

<!-- One positioned block so `MapView`'s `height: 100%` and the overlay below both
     resolve against the same box — `<astro-island>` is an unstyled inline element
     and is not one. -->
<div class="relative h-full w-full">
  <MapView
    bind:map={s.map}
    {center}
    {zoom}
    onclick={() => (selectedName = null)}
  >
    <MapClusterMarkers
      points={features}
      radius={CLUSTER_RADIUS}
      maxZoom={CLUSTER_MAX_ZOOM}
      sortKey={(item) =>
        (item.properties?.sortKey as number | undefined) ??
        -item.geometry.coordinates[1]}
      onpointclick={(props, [lng, lat]) => {
        selectedName = props.placeName;
        s.map?.flyTo({
          center: [lng, lat],
          zoom: Math.max(s.map.getZoom(), FOCUS_ZOOM),
          duration: 600,
        });
      }}
    >
      {#snippet pin(props)}
        <MapPin category={props.category} />
      {/snippet}
    </MapClusterMarkers>

    {#if selected}
      {@const position = resolvePosition(selected)}
      {#if position}
        <!-- `closeOnClick` off because MapView's own map-click handler already
             clears the selection; leaving both on means MapLibre tears the popup
             down from under the state that owns it. -->
        <Popup
          lnglat={position}
          offset={22}
          closeOnClick={false}
          class="compact-popup"
          onclose={() => (selectedName = null)}
        >
          <div class="flex flex-col gap-0.5">
            <div class="text-xs leading-tight font-semibold">
              {selected.name}
            </div>
            {#if selected.categories.length > 0}
              <div class="mt-0.5 flex flex-wrap gap-0.5">
                {#each selected.categories as category}
                  <span
                    class="inline-block rounded-sm bg-gray-200 px-1 py-px text-[9px] text-gray-800"
                    >{category}</span
                  >
                {/each}
              </div>
            {/if}
            {#if selected.notes}
              <p class="m-0 text-[10px] leading-snug text-gray-700">
                {selected.notes}
              </p>
            {/if}
          </div>
        </Popup>
      {/if}
    {/if}
  </MapView>

  {#if s.map && resolvedPlaces.length === 0}
    <div
      class="absolute inset-0 z-10 flex items-center justify-center bg-gray-100/95 text-gray-500 dark:bg-gray-800/95 dark:text-gray-400"
    >
      No places with coordinates to display
    </div>
  {/if}
</div>
