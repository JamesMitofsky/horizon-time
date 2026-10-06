<script module lang="ts">
  /**
   * The DOM event a map fires at its own element once it has painted.
   *
   * It bubbles, so `MapFrame.astro` can clear its loading overlay without the
   * island and the server-rendered frame sharing anything but the DOM — no ids
   * to keep in sync across the Astro boundary, and several maps on one page each
   * clear their own frame.
   */
  export const MAP_READY_EVENT = "map:ready";
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import type maplibregl from "maplibre-gl";
  import {
    MapLibre,
    AttributionControl,
    NavigationControl,
    FullScreenControl,
    GeolocateControl,
  } from "svelte-maplibre-gl";
  import rawMapStyle from "@/lib/basemap/map-style.json";
  import { OSM_ATTRIBUTION } from "@/lib/map";
  import { ensureMaplibreCss } from "@/lib/maplibre-css";

  // Linked at runtime rather than imported — see lib/maplibre-css.ts.
  ensureMaplibreCss();

  /**
   * The shell every MapLibre map on the site renders inside: it owns the style,
   * the controls, and everything about a map that is the same no matter what is
   * drawn on it — the load/error/timeout states, keeping the canvas the size of
   * its box, rounding its corners, and telling the loading frame when to clear.
   *
   * What is drawn on the map is not its business. Sources, layers, images and
   * popups come in through `children`, which is handed the live map instance, so
   * each island keeps its own data model instead of bending it to fit a shared
   * one.
   */
  type Props = {
    /** [lat, lon] — matching `lib/basemap/frames.ts`, not MapLibre's [lon, lat]. */
    center: [number, number];
    zoom?: number;
    minZoom?: number;
    maxZoom?: number;
    interactive?: boolean;
    scrollWheelZoom?: boolean;
    /** Zoom in/out buttons. Compass is always off — these maps do not rotate. */
    showNavigation?: boolean;
    showFullscreen?: boolean;
    /**
     * MapLibre's GeolocateControl: a "locate me" button that drops a blue dot at
     * the visitor's position plus an accuracy halo. MapLibre handles the
     * geolocation and (on iOS) the permission prompt on tap.
     */
    showLocate?: boolean;
    /** Show the attribution in MapLibre's collapsed-to-an-(i) form. */
    attributionCompact?: boolean;
    class?: string;
    /** Cursor over the canvas. Bind it to set `pointer` from a layer's hover events. */
    cursor?: string;
    /** The live map, for imperative calls: `flyTo`, `fitBounds`. */
    map?: maplibregl.Map;
    /** The GeolocateControl instance, for reading the position it resolves. */
    geolocate?: maplibregl.GeolocateControl;
    /**
     * Fired on a fatal (pre-load) map failure, so a caller can stop its own
     * loader and let the error surface.
     */
    onError?: (err: unknown) => void;
    /**
     * A click anywhere on the map.
     *
     * Registered before any layer this component's `children` add, and MapLibre
     * dispatches click handlers in registration order — so an island can dismiss
     * its popup here and let the layer's own handler re-open it for whatever was
     * actually hit, without the two racing.
     */
    onclick?: (ev: maplibregl.MapMouseEvent) => void;
    /** The visitor started panning — the signal that they have left a preset view. */
    ondragstart?: (ev: maplibregl.MapLibreEvent) => void;
    /** Sources, layers, images and popups. Given the live map instance. */
    children?: Snippet<[maplibregl.Map]>;
  };

  let {
    center,
    zoom = 14,
    minZoom,
    maxZoom,
    interactive = true,
    scrollWheelZoom = interactive,
    showNavigation = true,
    showFullscreen = false,
    showLocate = false,
    attributionCompact = false,
    class: className = "",
    cursor = $bindable(""),
    map = $bindable(),
    geolocate = $bindable(),
    onError,
    onclick,
    ondragstart,
    children,
  }: Props = $props();

  /**
   * The style document, bundled rather than fetched.
   *
   * Shipping it as a URL would put a 64KB round trip in front of every tile the
   * map will ever request — and that request could not even be issued until the
   * island had downloaded, hydrated and built a map, so it would land at the very
   * end of the page's network graph. Bundled, it is in memory by the time
   * `<MapLibre>` mounts and the first thing the map does is ask for tiles.
   *
   * Cloned per instance because MapLibre takes ownership of the object it is
   * handed and writes to it; two maps sharing this import would share those
   * mutations.
   */
  const mapStyle = structuredClone(
    rawMapStyle,
  ) as maplibregl.StyleSpecification;

  // `isLoaded` tracks the real map `load` event only. It is never forced true on
  // a timer — a blank or hung map must not masquerade as loaded, or the frame
  // clears over nothing and later errors get swallowed by the post-load gate.
  let isLoaded = $state(false);
  let hasError = $state(false);

  /** The element `MapFrame.astro`'s overlay listens on. */
  let root = $state<HTMLDivElement | undefined>();

  // One-shot: whichever of the paths below gets there first, the frame is told
  // exactly once.
  //
  // What counts as "painted" decides how long the visitor looks at a picture of
  // a map instead of the map, so three things race for it:
  //
  // - `load`, once the style is parsed and the first frame is drawn. The normal
  //   winner and the earliest honest moment — hence the `isStyleLoaded()` guard,
  //   since `load` can fire with the style still resolving.
  // - `idle`, once every tile in view has loaded *and* rendered. Much later, and
  //   only the winner when `load` fired before the style settled.
  // - failure, either an error or the load timeout below. A stale picture is
  //   still better than a loading state that never ends, and the error card this
  //   component renders is *underneath* the overlay.
  let signalledReady = false;
  function signalReady() {
    if (signalledReady) return;
    signalledReady = true;
    // One frame of slack: `load` fires *before* the browser has composited that
    // first frame, so revealing synchronously can dissolve to a blank canvas.
    requestAnimationFrame(() =>
      root?.dispatchEvent(new CustomEvent(MAP_READY_EVENT, { bubbles: true })),
    );
  }

  // Keep the canvas the same size as the box it sits in.
  //
  // MapLibre already watches the container, but not in a way this layout can
  // rely on (`Map._setupResizeObserver`): it *discards its observer's first
  // callback* — so any size the box settles into between construction and that
  // first delivery is never applied — and throttles the rest to 50ms, which the
  // canvas spends overhanging the frame's rounded corners mid-drag. Both show up
  // as a map drawn at the wrong size for its box.
  //
  // `resize()` only reads the container rect and re-sizes the drawing buffer;
  // running it per animation frame is cheaper than being wrong for three of them.
  $effect(() => {
    const el = root;
    const m = map;
    if (!el || !m) return;

    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => m.resize());
    });
    observer.observe(el);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  });

  // Hard ceiling: MapLibre can sit forever if the tile host stalls without ever
  // firing `load` or `error`. Give up at 20s so the frame can't spin
  // indefinitely — surface the fallback instead.
  const LOAD_TIMEOUT_MS = 20_000;
  $effect(() => {
    if (isLoaded || hasError) return;
    const timer = setTimeout(() => {
      if (!isLoaded) {
        console.error("MapLibre load timeout after", LOAD_TIMEOUT_MS, "ms");
        hasError = true;
        signalReady();
        onError?.(new Error("Map load timed out"));
      }
    }, LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  });

  // Defer painting the fallback: a genuine failure persists past the delay, while
  // a flash from tearing the map down during navigation never does — so no error
  // UI blinks on the outgoing page.
  let showError = $state(false);
  $effect(() => {
    if (!hasError) {
      showError = false;
      return;
    }
    const t = setTimeout(() => (showError = true), 400);
    return () => clearTimeout(t);
  });

  // Map, style and tile failures surface here. Flag once so the fallback replaces
  // the frame instead of leaving a stuck spinner or a blank canvas. Only fatal
  // (pre-load) failures trip it — a lone tile 404 on a working map shouldn't wipe
  // the whole view.
  function handleError(ev: maplibregl.ErrorEvent) {
    console.error("MapLibre error", ev.error);
    if (!isLoaded) {
      hasError = true;
      signalReady();
      onError?.(ev.error);
    }
  }

  function handleLoad() {
    isLoaded = true;
    map?.touchZoomRotate.disableRotation();
    if (map?.isStyleLoaded()) signalReady();
  }
</script>

<div bind:this={root} class="map-view-root relative h-full w-full {className}">
  {#if showError}
    <div
      class="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-gray-100 px-6 text-center text-gray-600 dark:bg-gray-800 dark:text-gray-300"
    >
      <p class="m-0 text-sm font-semibold">Map couldn't load</p>
      <p class="m-0 text-xs opacity-80">Check your connection and try again.</p>
    </div>
  {/if}

  <!-- Fully opaque throughout, and deliberately not faded in. Fading the map up
       while the frame's overlay sits on top of it is a cross-fade rather than a
       reveal: for its whole length both layers are part transparent, so the map
       dims on its way in instead of simply being uncovered. Nothing is lost by
       leaving it solid — until `MapFrame`'s overlay clears, this is hidden behind
       it — and it keeps a live WebGL canvas out of a composited opacity
       animation. -->
  <!-- `cursor` goes down one-way: it is bindable on *this* component so an island
       can drive it from a layer's hover events, but `<MapLibre>` declares it as a
       plain prop, and `bind:` against a prop that is not `$bindable` throws. -->
  <MapLibre
    bind:map
    {cursor}
    style={mapStyle}
    inlineStyle="height: 100%; width: 100%;"
    autoloadGlobalCss={false}
    attributionControl={false}
    center={[center[1], center[0]]}
    {zoom}
    {minZoom}
    {maxZoom}
    dragPan={interactive}
    dragRotate={false}
    pitchWithRotate={false}
    touchPitch={false}
    scrollZoom={scrollWheelZoom}
    doubleClickZoom={interactive}
    touchZoomRotate={interactive}
    boxZoom={interactive}
    keyboard={interactive}
    onload={handleLoad}
    onidle={signalReady}
    onerror={handleError}
    {onclick}
    {ondragstart}
  >
    {#snippet children(mapInstance)}
      <AttributionControl
        compact={attributionCompact}
        customAttribution={OSM_ATTRIBUTION}
      />

      {#if showNavigation}
        <NavigationControl showCompass={false} position="top-right" />
      {/if}

      {#if showFullscreen}
        <FullScreenControl position="top-right" />
      {/if}

      {#if showLocate}
        <GeolocateControl
          bind:control={geolocate}
          position="top-right"
          positionOptions={{
            enableHighAccuracy: true,
            timeout: 10000,
            maximumAge: 60000,
          }}
          trackUserLocation
        />
      {/if}

      {@render children?.(mapInstance)}
    {/snippet}
  </MapLibre>
</div>

<style>
  /* Rounds the map to the corner of the frame it sits in.
     The symptom this exists for: the frame's corners look right for the first
     couple of seconds and then square off. That is not the corner changing — it
     is `MapFrame` removing its loading overlay. The overlay's paper and glass are
     ordinary painted content, they round on their own, and while they are up they
     cover the canvas. What is underneath was never rounded.

     A WebGL canvas is composited on its own layer, and a layer is not clipped by
     an ancestor's `border-radius` + `overflow` — the compositor needs a clip it
     can apply itself. So the rounding is stated twice, on purpose:

     - `clip-path` on this element, which the compositor applies to the whole
       subtree, canvas included. This is the one that does the work.
     - `border-radius` directly on the canvas and its container, as the fallback
       for anything that ignores the first.

     Both read `--map-frame-radius` straight rather than chaining through
     `border-radius: inherit`. A custom property crosses `<astro-island>` and any
     wrapper between here and the canvas; an `inherit` chain silently resolves to
     0 the moment one link doesn't opt in. The fallback value keeps a map used
     outside a frame square. */
  .map-view-root {
    border-radius: var(--map-frame-radius, 0);
    overflow: hidden;
    clip-path: inset(0 round var(--map-frame-radius, 0));
  }

  .map-view-root :global(.maplibregl-map),
  .map-view-root :global(.maplibregl-canvas-container),
  .map-view-root :global(.maplibregl-canvas) {
    border-radius: var(--map-frame-radius, 0);
  }
</style>
