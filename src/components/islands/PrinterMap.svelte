<script lang="ts">
  import type maplibregl from "maplibre-gl";
  import {
    GeoJSONSource,
    LineLayer,
    SymbolLayer,
    Popup,
  } from "svelte-maplibre-gl";
  import { RefreshCw } from "@lucide/svelte";
  import MapView from "@/components/islands/MapView.svelte";
  import MapImages from "@/components/islands/MapImages.svelte";
  import type { PrinterLocation } from "@/lib/printers";
  import { printerIconId, printerImages, SPRITE_OFFSET } from "@/lib/map-icons";
  import { fetchRoute, EMPTY_ROUTE, type RouteResult } from "@/lib/map";
  import { viewForViewport } from "@/lib/basemap/frames";
  import {
    printerState as s,
    RESTRICTED,
  } from "@/lib/island-state/printers.svelte";

  // The map, and only the map. The legend and campus buttons are a sibling island
  // — see `PrinterControls.svelte`.

  let { locations }: { locations: PrinterLocation[] } = $props();

  // Read back out of the frame spec rather than restated here — see the same note
  // in `BikeParkingMap.svelte`.
  const { center, zoom } = viewForViewport("gw-printers");

  const images = printerImages(new Set(locations.map((l) => l.category)));

  const SIZE_EXPR: maplibregl.ExpressionSpecification = [
    "interpolate",
    ["linear"],
    ["zoom"],
    12,
    0.35,
    13,
    0.4,
    14,
    0.5,
    15,
    0.8,
    16,
    1,
  ];

  let cursor = $state("");
  let route = $state<RouteResult | null>(null);
  let selectedCode = $state<string | null>(null);
  let geolocate = $state<maplibregl.GeolocateControl | undefined>();

  const locationByCode = $derived(
    new Map(locations.map((l) => [l.buildingCode, l])),
  );
  const selected = $derived(
    selectedCode ? locationByCode.get(selectedCode) : undefined,
  );

  const visibleLocations = $derived(
    s.showRestricted
      ? locations
      : locations.filter((l) => !RESTRICTED.includes(l.category)),
  );

  const data = $derived<GeoJSON.FeatureCollection<GeoJSON.Point>>({
    type: "FeatureCollection",
    features: visibleLocations.map((l) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [l.lng, l.lat] },
      properties: {
        icon: printerIconId(l.category),
        buildingCode: l.buildingCode,
        sortKey: -l.lat,
      },
    })),
  });

  // GeolocateControl owns the button, the marker and the accuracy circle; we only
  // mirror its result into shared state so the Directions action has an origin.
  $effect(() => {
    const control = s.map && geolocate;
    if (!control) return;
    const onGeolocate = (e: GeolocationPosition) => {
      s.userLocation = { lat: e.coords.latitude, lng: e.coords.longitude };
      s.locationError = null;
      s.activeCampus = "";
    };
    const onError = (e: GeolocationPositionError) => {
      s.userLocation = null;
      if (e.code === e.PERMISSION_DENIED)
        s.locationError =
          "Location access denied. To enable: Settings > Safari > Location > Allow";
    };
    control.on("geolocate", onGeolocate);
    control.on("error", onError);
    return () => {
      control.off("geolocate", onGeolocate);
      control.off("error", onError);
    };
  });

  // Compute/clear the route as its endpoints change.
  $effect(() => {
    if (!s.userLocation || !s.destination) {
      route = null;
      s.routing = false;
      return;
    }
    s.routing = true;
    let cancelled = false;
    fetchRoute(s.userLocation, s.destination, "foot")
      .then((r) => {
        if (cancelled) return;
        route = r;
        if (r)
          s.map?.fitBounds(r.bounds, {
            padding: 60,
            duration: 800,
            maxZoom: 17,
          });
      })
      .finally(() => !cancelled && (s.routing = false));
    return () => (cancelled = true);
  });
</script>

<!-- One positioned block so `MapView`'s `height: 100%` and the overlay below both
     resolve against the same box — `<astro-island>` is an unstyled inline element
     and is not one. -->
<div class="relative h-full w-full">
  <MapView
    bind:map={s.map}
    bind:geolocate
    bind:cursor
    {center}
    {zoom}
    showFullscreen
    showLocate
    onclick={() => (selectedCode = null)}
    ondragstart={() => (s.activeCampus = "")}
  >
    <!-- Alternatives underneath, chosen route on top. -->
    <GeoJSONSource id="route-alt" data={route?.alt ?? EMPTY_ROUTE}>
      <LineLayer
        layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{
          "line-color": "#9ca3af",
          "line-width": 3,
          "line-opacity": 0.5,
        }}
      />
    </GeoJSONSource>
    <GeoJSONSource id="route-main" data={route?.main ?? EMPTY_ROUTE}>
      <LineLayer
        layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{
          "line-color": "#3b82f6",
          "line-width": 5,
          "line-opacity": 0.85,
        }}
      />
    </GeoJSONSource>

    <!-- MapImages holds its children back until every badge is on the GPU, so
         the layer never renders against a missing icon. -->
    <MapImages {images}>
      <GeoJSONSource id="printers" {data}>
        <SymbolLayer
          layout={{
            "icon-image": ["get", "icon"],
            "icon-size": SIZE_EXPR,
            "icon-allow-overlap": true,
            "icon-anchor": "bottom",
            // Cancels the shadow padding the sprite carries, so the badge's own
            // bottom edge rather than its canvas edge sits on the coordinate.
            "icon-offset": SPRITE_OFFSET,
            "symbol-sort-key": ["get", "sortKey"],
          }}
          onclick={(ev) => {
            const code = ev.features?.[0]?.properties?.buildingCode;
            if (typeof code === "string") selectedCode = code;
          }}
          onmouseenter={() => (cursor = "pointer")}
          onmouseleave={() => (cursor = "")}
        />
      </GeoJSONSource>
    </MapImages>

    {#if selected}
      {@const l = selected}
      <!-- `closeOnClick` off because MapView's own map-click handler already
           clears the selection; leaving both on means MapLibre tears the popup
           down from under the state that owns it. -->
      <Popup
        lnglat={[l.lng, l.lat]}
        closeOnClick={false}
        onclose={() => (selectedCode = null)}
      >
        <div class="max-w-xs text-sm">
          <h3 class="mb-1 font-bold">{l.buildingName}</h3>
          <p class="mb-2 text-xs text-gray-600">{l.buildingCode}</p>
          <ul class="mt-1 mb-3 space-y-1 text-xs">
            {#each l.locations as loc}
              <li class="flex items-baseline">
                <span class="mr-1 flex-shrink-0">•</span>
                <span>
                  {loc.name}
                  {#if loc.sub_locations && loc.sub_locations.length > 0}
                    <ul class="mt-0.5 ml-2 space-y-0.5">
                      {#each loc.sub_locations as sub}
                        <li class="flex items-baseline">
                          <span class="mr-1 flex-shrink-0">◦</span>
                          <span>{sub.name}</span>
                        </li>
                      {/each}
                    </ul>
                  {/if}
                </span>
              </li>
            {/each}
          </ul>
          {#if l.bulk}
            <p class="mb-3 text-xs text-blue-600">Bulk printer</p>
          {/if}
          <div class="flex gap-2">
            <button
              disabled={!s.userLocation}
              onclick={() => {
                s.destination = { lat: l.lat, lng: l.lng };
                selectedCode = null;
              }}
              class="flex flex-1 items-center justify-center gap-1.5 rounded bg-blue-600 px-3 py-1.5 text-xs text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-400"
            >
              Directions
            </button>
            <a
              href={`https://www.google.com/maps/?q=${l.lat},${l.lng}`}
              target="_blank"
              rel="noopener noreferrer"
              class="flex flex-1 items-center justify-center rounded bg-gray-200 px-3 py-1.5 text-xs text-gray-600 no-underline transition-colors hover:bg-gray-300"
            >
              Google Maps
            </a>
          </div>
        </div>
      </Popup>
    {/if}
  </MapView>

  {#if s.routing}
    <div
      class="absolute top-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3 shadow-lg dark:border-gray-700 dark:bg-gray-800"
    >
      <RefreshCw size={20} class="animate-spin text-blue-500" />
      <span class="text-sm font-medium text-gray-700 dark:text-gray-300"
        >Calculating route…</span
      >
    </div>
  {/if}
</div>
