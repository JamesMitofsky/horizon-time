import type { Cafe } from "./types";

/**
 * The view the café map opens on — lifted from the coffee tracker
 * (packages/ui/src/lib/initial-map-view.ts) and narrowed to the three functions
 * a map needs: where to point, how far in, and how far out a pinch may go.
 *
 * This used to be MapLibre's job: `<Map initialViewState={{ bounds }}>` measures
 * the container at mount and solves for the zoom that frames those bounds. That
 * answer is correct but *late* — it exists only once the engine has parsed and
 * laid out, which makes both the tile set and the on-screen geometry unknowable
 * ahead of time. Nothing can be prefetched for a view nobody can predict, and no
 * pre-rendered image can line up with it. Solving it from the café data instead
 * makes the opening view a constant.
 *
 * What did not come over is everything downstream of that constant: the tile
 * enumeration that lets the tracker's pages name their first tiles in `<head>`,
 * and the placeholder geometry that lets it pre-render the first frame as an
 * image. Both need a build step this snippet does not have, and the exhibit
 * shows the map rather than the trick that hides its arrival.
 *
 * `MAP_FRAME` is the one part rewritten rather than copied. The numbers are the
 * exhibit's box, not the tracker's page: a map answers a smaller frame by
 * showing less ground, not by drawing the same view smaller, so a zoom solved
 * against a full-width app screen would frame these cafés differently in the
 * playground's column. Keep these in step with the box in `DemoCafeGuide` and
 * `.cafe-guide-demo` in playground.astro — the zoom is only correct for the box
 * it was solved for.
 */

/** MapLibre's vector tile size. Zoom is defined against it: world = SIZE * 2^zoom. */
export const TILE_SIZE = 512;

const MAP_FRAME = {
  /**
   * The playground column as it was when the zoom below was solved — the old
   * `max-w-4xl` frame less its gutter. `page-column` now caps the column at
   * 832px, so the real desktop box is 792px. Left at the wider number because
   * it cannot change the answer: the zoom is solved against
   * `referenceViewport`, a phone, where the gutter binds and this cap does not,
   * and on desktop it is the 60vh height that binds regardless.
   */
  maxWidth: 856,
  /** The `page-column` gutter — 20px a side. */
  gutter: 40,
  /**
   * The smallest viewport the layout supports — a 320px phone, portrait. Sets
   * the zoom-out floor. The height matters now that the box is a share of the
   * viewport with no floor of its own: the smallest screen gives the map the
   * smallest box, and the floor has to hold every café inside *that*.
   */
  minViewportWidth: 320,
  minViewportHeight: 568,
  /**
   * `min(34rem, 60vh - 8.5rem)` on the demo box, as three numbers: the exhibit
   * is capped at 60vh by the playground, the dial under the map takes a fixed
   * 8.5rem of it, and the map wants no more than 34rem in any case.
   */
  maxHeight: 544,
  viewportHeightShare: 0.6,
  dialHeight: 136,
  /**
   * The viewport the opening zoom is solved for — a common phone, because that
   * is the harder case: it is the narrowest frame the cafés have to fit inside,
   * and every wider screen shows the same ground with room to spare.
   */
  referenceViewport: { width: 410, height: 890 },
  /**
   * Inset applied to the frame before solving the fit, so the café bounds stop
   * short of the edge rather than touching it. A pin is 40px drawn around its
   * café's coordinate, so anything under 20 here cuts the outermost pin in half
   * even at the reference viewport, where the bounds fit exactly.
   */
  padding: 24,
} as const;

/** Web Mercator projection into the unit square, north-west origin. */
function project(lng: number, lat: number): [number, number] {
  return [
    (180 + lng) / 360,
    (180 -
      (180 / Math.PI) *
        Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))) /
      360,
  ];
}

/** Inverse of {@link project} — unit-square y back to latitude. */
function unprojectLat(y: number): number {
  return (
    (360 / Math.PI) * (Math.atan(Math.exp(Math.PI * (1 - 2 * y))) - Math.PI / 4)
  );
}

export type MapView = {
  /** [lng, lat] — the exact center MapLibre should open on. */
  center: [number, number];
  zoom: number;
};

/** The frame's CSS pixel size at a given viewport, matching the exhibit's CSS. */
function frameSize(viewportWidth: number, viewportHeight: number) {
  return {
    width: Math.min(viewportWidth - MAP_FRAME.gutter, MAP_FRAME.maxWidth),
    height: Math.min(
      viewportHeight * MAP_FRAME.viewportHeightShare - MAP_FRAME.dialHeight,
      MAP_FRAME.maxHeight,
    ),
  };
}

/**
 * The zoom at which the cafés' bounds exactly fill a frame of this pixel size —
 * the same value MapLibre's `fitBounds` would have solved for.
 */
function fitZoom(
  cafes: Cafe[],
  frame: { width: number; height: number },
): number {
  const lngs = cafes.map((c) => c.lng);
  const lats = cafes.map((c) => c.lat);
  const sw = project(Math.min(...lngs), Math.min(...lats));
  const ne = project(Math.max(...lngs), Math.max(...lats));
  const spanX = Math.abs(ne[0] - sw[0]);
  const spanY = Math.abs(ne[1] - sw[1]);
  const usableW = frame.width - 2 * MAP_FRAME.padding;
  const usableH = frame.height - 2 * MAP_FRAME.padding;
  // A single café (or several at one point) spans nothing — there is no bounding
  // box to fit, so fall back to a normal street-level zoom rather than dividing
  // by zero and handing MapLibre Infinity.
  if (spanX <= 0 && spanY <= 0) return 14;
  return Math.min(
    spanX > 0 ? Math.log2(usableW / (spanX * TILE_SIZE)) : Infinity,
    spanY > 0 ? Math.log2(usableH / (spanY * TILE_SIZE)) : Infinity,
  );
}

/** The Mercator midpoint of the cafés. Independent of viewport entirely. */
function boundsCenter(cafes: Cafe[]): [number, number] {
  const lngs = cafes.map((c) => c.lng);
  const lats = cafes.map((c) => c.lat);
  const sw = project(Math.min(...lngs), Math.min(...lats));
  const ne = project(Math.max(...lngs), Math.max(...lats));
  return [
    (Math.min(...lngs) + Math.max(...lngs)) / 2,
    unprojectLat((sw[1] + ne[1]) / 2),
  ];
}

/**
 * How far out any viewport may zoom: the view that holds every café on the
 * narrowest supported screen.
 *
 * This is what makes a tighter opening zoom safe. Pin the floor to whatever the
 * map opened at and a café outside the opening frame can only be reached by
 * panning; pinned here, one pinch always brings the whole guide into view.
 */
function zoomOutFloor(cafes: Cafe[]): number {
  const narrowest = frameSize(
    MAP_FRAME.minViewportWidth,
    MAP_FRAME.minViewportHeight,
  );
  return fitZoom(cafes, narrowest);
}

export type GuideMapView = MapView & {
  /** The `minZoom` the map is pinned to. See {@link zoomOutFloor}. */
  minZoom: number;
};

/** The fixed camera for the guide map: opening view plus its zoom floor. */
export function guideMapView(cafes: Cafe[]): GuideMapView {
  const reference = frameSize(
    MAP_FRAME.referenceViewport.width,
    MAP_FRAME.referenceViewport.height,
  );
  return {
    center: boundsCenter(cafes),
    zoom: fitZoom(cafes, reference),
    minZoom: zoomOutFloor(cafes),
  };
}
