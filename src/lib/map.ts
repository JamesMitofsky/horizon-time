// The basemap style itself lives in `lib/basemap/map-style.json` and is owned by
// `MapView.svelte`, which clones it per instance — MapLibre writes to the style
// object it is handed, so a shared import would share those mutations.

export const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

// MapLibre works in [lng, lat] order (GeoJSON convention).
export type LngLat = { lng: number; lat: number };

// ── Icon images ───────────────────────────────────────────────────────────────
// `MapImages.svelte` owns registration, loading and readiness — it holds its
// children back until every image is on the GPU, so a symbol layer inside it
// never renders against a missing sprite. All this has to do is describe the
// sprite: a URL, and the ratio it is drawn at. Rendered at 2x so it stays crisp
// on retina.
//
// The sprites are SVG data URIs, which is why they go through an
// `HTMLImageElement` in `MapImages` rather than MapLibre's own `loadImage` — see
// the note there. Nothing about the URI is special; what handles it is.

/** One entry of `<MapImages images={...}>`: a URL plus how it is drawn. */
export type ImageSpec = { url: string; pixelRatio: number };

export function svgImage(svg: string, pixelRatio = 2): ImageSpec {
  const withNs = svg.includes("xmlns")
    ? svg
    : svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  return {
    url: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(withNs),
    pixelRatio,
  };
}

// ── Routing (OSRM) ────────────────────────────────────────────────────────────
// Returns plain GeoJSON. Rendering is <GeoJSON> + <LineLayer> in the caller, so
// nothing here touches a map instance.

export type RoutingProfile = "foot" | "bike" | "driving";

const OSRM_BASE = "https://router.project-osrm.org/route/v1";

const EMPTY: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

export const EMPTY_ROUTE = EMPTY;

export interface RouteResult {
  /** Shortest route, ready for a <LineLayer>. */
  main: GeoJSON.FeatureCollection;
  /** Remaining alternatives, drawn underneath. */
  alt: GeoJSON.FeatureCollection;
  distance: number; // meters
  duration: number; // seconds
  bounds: [number, number, number, number]; // [w, s, e, n], for fitBounds
}

interface OsrmRoute {
  geometry: GeoJSON.LineString;
  distance: number;
  duration: number;
}

const lineFeature = (geometry: GeoJSON.LineString): GeoJSON.Feature => ({
  type: "Feature",
  properties: {},
  geometry,
});

export async function fetchRoute(
  from: LngLat,
  to: LngLat,
  profile: RoutingProfile,
): Promise<RouteResult | null> {
  const coords = `${from.lng},${from.lat};${to.lng},${to.lat}`;
  const url = `${OSRM_BASE}/${profile}/${coords}?alternatives=3&overview=full&geometries=geojson`;

  let routes: OsrmRoute[] = [];
  try {
    const res = await fetch(url);
    const json = await res.json();
    routes = json?.routes ?? [];
  } catch {
    return null;
  }
  if (routes.length === 0) return null;

  const shortestIdx = routes.reduce(
    (best, r, i) => (r.distance < routes[best].distance ? i : best),
    0,
  );
  const main = routes[shortestIdx];
  const alts = routes.filter((_, i) => i !== shortestIdx);

  let w = Infinity,
    s = Infinity,
    e = -Infinity,
    n = -Infinity;
  for (const [lng, lat] of main.geometry.coordinates as [number, number][]) {
    if (lng < w) w = lng;
    if (lng > e) e = lng;
    if (lat < s) s = lat;
    if (lat > n) n = lat;
  }

  return {
    main: { type: "FeatureCollection", features: [lineFeature(main.geometry)] },
    alt: {
      type: "FeatureCollection",
      features: alts.map((r) => lineFeature(r.geometry)),
    },
    distance: main.distance,
    duration: main.duration,
    bounds: [w, s, e, n],
  };
}
