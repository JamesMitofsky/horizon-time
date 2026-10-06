<script lang="ts">
  import { onMount } from "svelte";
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
  import { getBikeParkingWithinRadius } from "@/lib/bike-parking";
  import { svgCircleBadge, SPRITE_OFFSET } from "@/lib/map-icons";
  import {
    svgImage,
    fetchRoute,
    EMPTY_ROUTE,
    type RouteResult,
  } from "@/lib/map";
  import { viewForViewport } from "@/lib/basemap/frames";
  import { bikeParkingState as s } from "@/lib/island-state/bike-parking.svelte";

  // The map, and only the map. The buttons that drive it are a sibling island —
  // see `BikeParkingControls.svelte` and the note in the shared state module.

  // Read back out of the frame spec rather than restated here: this map dissolves
  // out of a picture pre-rendered at exactly this centre and zoom, and two copies
  // of those numbers are two things to keep in step.
  const { center, zoom } = viewForViewport("bike-parking");

  // Single GPU sprite (green circle + parking glyph), scaled with zoom.
  const PARKING_GLYPH =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 17V7h4a3 3 0 0 1 0 6H9"/></svg>';
  const ICON = "bike-parking";
  const images = {
    [ICON]: svgImage(svgCircleBadge(28, "#10b981", PARKING_GLYPH, 16)),
  };
  const SIZE_EXPR: maplibregl.ExpressionSpecification = [
    "interpolate",
    ["linear"],
    ["zoom"],
    10,
    0.43,
    18,
    1,
  ];

  let cursor = $state("");
  let geolocate = $state<maplibregl.GeolocateControl | undefined>();
  let route = $state<RouteResult | null>(null);
  /** The rack whose popup is open, as its own feature properties. */
  let selected = $state<{
    lng: number;
    lat: number;
    tags: Record<string, string>;
  } | null>(null);

  const data = $derived<GeoJSON.FeatureCollection<GeoJSON.Point>>({
    type: "FeatureCollection",
    features: s.items.map((p) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [p.lon, p.lat] },
      properties: {
        ...(p.tags ?? {}),
        lat: p.lat,
        lon: p.lon,
        sortKey: -p.lat,
      },
    })),
  });

  onMount(() => {
    // Live Overpass fetch (client-side).
    getBikeParkingWithinRadius()
      .then((res) => (s.items = res.items))
      .catch(
        () =>
          (s.loadError =
            "OpenStreetMap data is temporarily unavailable. Please try again shortly."),
      )
      .finally(() => (s.loading = false));
  });

  // The map failed before it could ever show anything. Stop the island's own
  // loader (MapView shows its own error card underneath) rather than spinning
  // forever on top of it.
  function onMapError() {
    s.loading = false;
  }

  // GeolocateControl owns the button, the marker and the accuracy circle; we only
  // mirror its result into shared state so the Directions action has an origin.
  $effect(() => {
    const control = s.map && geolocate;
    if (!control) return;
    const onGeolocate = (e: GeolocationPosition) => {
      s.userLocation = { lat: e.coords.latitude, lng: e.coords.longitude };
      s.locationError = null;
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
    fetchRoute(s.userLocation, s.destination, "bike")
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

<!-- One positioned block so `MapView`'s `height: 100%` and the overlays below both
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
    onError={onMapError}
    onclick={() => (selected = null)}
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

    <!-- MapImages holds its children back until the sprite is on the GPU, so the
         layer never renders against a missing icon. -->
    <MapImages {images}>
      <GeoJSONSource id="bike-parking" {data}>
        <SymbolLayer
          layout={{
            "icon-image": ICON,
            "icon-size": SIZE_EXPR,
            "icon-allow-overlap": true,
            "icon-anchor": "bottom",
            // Cancels the shadow padding the sprite carries, so the badge's own
            // bottom edge rather than its canvas edge sits on the coordinate.
            "icon-offset": SPRITE_OFFSET,
            "symbol-sort-key": ["get", "sortKey"],
          }}
          onclick={(ev) => {
            const props = ev.features?.[0]?.properties;
            if (!props) return;
            selected = {
              lng: props.lon as number,
              lat: props.lat as number,
              tags: props as Record<string, string>,
            };
          }}
          onmouseenter={() => (cursor = "pointer")}
          onmouseleave={() => (cursor = "")}
        />
      </GeoJSONSource>
    </MapImages>

    {#if selected}
      {@const t = selected.tags}
      <!-- `closeOnClick` off because MapView's own map-click handler already clears
           the selection; leaving both on means MapLibre tears the popup down from
           under the state that owns it. -->
      <Popup
        lnglat={[selected.lng, selected.lat]}
        closeOnClick={false}
        onclose={() => (selected = null)}
      >
        <div class="max-w-xs text-sm">
          <h3 class="mb-2 font-bold">Bike Parking</h3>
          {#if t.description}
            <p class="mb-2 text-xs text-gray-700">{t.description}</p>
          {/if}
          <div class="mb-3 space-y-1 text-xs">
            {#if t.bicycle_parking}
              <p class="text-gray-600">
                <span class="font-semibold">Type:</span>
                {t.bicycle_parking.replace(/_/g, " ")}
              </p>
            {/if}
            {#if t.capacity}
              <p class="text-gray-600">
                <span class="font-semibold">Capacity:</span>
                {t.capacity} bikes
              </p>
            {/if}
            {#if t.covered === "yes"}
              <p class="text-gray-600">
                <span class="font-semibold">Covered:</span> Yes
              </p>
            {/if}
            {#if t.fee === "yes"}
              <p class="text-gray-600">
                <span class="font-semibold">Fee:</span> Yes
              </p>
            {/if}
            <p class="text-gray-500">
              {selected.lat.toFixed(4)}, {selected.lng.toFixed(4)}
            </p>
          </div>
          <div class="flex gap-2">
            <button
              disabled={!s.userLocation}
              onclick={() => {
                s.destination = { lat: selected!.lat, lng: selected!.lng };
                selected = null;
              }}
              class="flex flex-1 items-center justify-center gap-1.5 rounded bg-blue-600 px-3 py-1.5 text-xs text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-400"
            >
              Directions
            </button>
            <a
              href={`https://www.google.com/maps/?q=${selected.lat},${selected.lng}`}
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

  <!-- Sits above the map but below `MapFrame`'s loading overlay, which is what
       the visitor is actually looking at until the basemap paints. -->
  {#if s.loading}
    <div
      class="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-gray-100/80 text-gray-500 dark:bg-gray-800/80 dark:text-gray-400"
    >
      <RefreshCw size={22} class="animate-spin" />
      <span class="text-sm">Loading bike parking…</span>
    </div>
  {/if}

  {#if s.loadError}
    <div
      class="absolute inset-0 z-10 flex items-center justify-center bg-gray-100/90 px-6 text-center text-sm text-gray-600 dark:bg-gray-800/90 dark:text-gray-300"
    >
      {s.loadError}
    </div>
  {/if}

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
