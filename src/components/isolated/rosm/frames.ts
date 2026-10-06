/**
 * Lifted from the rosm monorepo (apps/site `lib/basemap/frames.ts`), and the
 * one file that had to be rewritten rather than copied.
 *
 * This module is a contract between three things that must agree exactly: the
 * map opens on a hard-coded centre and zoom, a build step pre-renders a
 * thumbnail of that exact view, and `MapFrame` paints the thumbnail while
 * MapLibre is still downloading — so the hand-off from picture to live map is a
 * dissolve rather than a jump. That hand-off is a good part of what this exhibit
 * is *for*, so all three halves are carried over, not just the camera.
 *
 * The numbers below are not the app's. They can't be: a map answers a smaller
 * box by showing less ground, not by drawing the same view smaller, so a zoom
 * carried over from the app's 512px square hero would frame this larger square
 * differently. What is carried over is the rule the app derives them by — both
 * breakpoints show the same ground, and that ground is the route's bounding box
 * plus a margin.
 */

/** Identifies one map *in one place on the site*. */
export type MapFrameId = "demo-run";

/**
 * The basemap's paper colour — the `background` layer of `map-style.json`.
 *
 * Restated here rather than read out of the style document because the loading
 * frame needs it in the served HTML, and the style is a 64KB import that only
 * the island pulls. Keep in step with that layer if the basemap is ever
 * re-themed.
 */
export const BASEMAP_BACKGROUND = "#fbf8f3";

export type MapFrameVariant = {
  /**
   * The media query that selects this variant, or `null` for the fallback.
   *
   * The map picks its opening zoom off a `matchMedia` breakpoint, so this is
   * where the breakpoint is stated — a component that restated it would be free
   * to drift from it. Listed mobile-first.
   */
  media: string | null;
  /** [lat, lon] — the exact centre the map opens on. */
  center: [number, number];
  /** The exact zoom the map opens on, for viewports this variant matches. */
  zoom: number;
  /** The frame's CSS pixel size at a representative viewport of this variant. */
  frame: { width: number; height: number };
};

export type MapFrameSpec = {
  /** Human note about which component and which page this frame belongs to. */
  description: string;
  variants: MapFrameVariant[];
};

/** Centre of the demo route — mirrors `DC_CENTER` in `demoRoute.ts`. */
const DEMO_CENTER: [number, number] = [38.9068, -77.0331];

/**
 * The box the exhibit gives the map, per breakpoint.
 *
 * The exhibit's box is square (`aspect-ratio: 1` on `.map-demo`), so each
 * variant's height is just its width. Narrow is the playground column on a
 * 390px phone, where only the `page-column` gutter binds.
 *
 * Wide is no longer the column. The playground caps every exhibit at 60vh, and
 * a square box takes that cap on its width (`.square-demo`), so the desktop box
 * is `min(792px, 60vh)` — a number that moves with the window's *height*, which
 * a per-width breakpoint cannot follow. 480 is 60vh of an 800px-tall viewport,
 * a middling laptop, and one zoom has to serve the range around it.
 *
 * Which way the error runs matters, and only in one direction: a box wider than
 * this frame shows the route with margin to spare, while a box narrower than it
 * eats into the ~14% margin the zoom below leaves and, past about 690px of
 * viewport height, starts cutting the ends of the route off. The dissolve is
 * not at stake either way — the thumbnail is `cover`-fit and rendered at this
 * same zoom and centre, so it shows whatever ground the live map shows.
 */
const WIDE_FRAME = { width: 480, height: 480 };
const NARROW_FRAME = { width: 350, height: 350 };

/**
 * Opening zooms, worked out from the route rather than chosen by eye.
 *
 * `DC_ROUTE`'s bounding box is about 6.6km east–west by 5.3km north–south, and
 * at DC's latitude a zoom level covers 31,198km of world across 512·2^z pixels.
 * Each variant takes the zoom that fits the binding axis of its own box with
 * ~15% margin — width on both, the boxes being square and the route wider than
 * it is tall — which is what keeps the loop the same size relative to its frame
 * on both.
 *
 * Rounded to two places: MapLibre takes fractional zoom, and a rounded-to-whole
 * level here is up to a factor of √2 of framing.
 */
const WIDE_ZOOM = 11.91;
const NARROW_ZOOM = 11.46;

export const MAP_FRAMES: Record<MapFrameId, MapFrameSpec> = {
  "demo-run": {
    description:
      "DemoRunMap in the UX Playground exhibit (ux-playground.astro)",
    variants: [
      {
        media: "(max-width: 767px)",
        center: DEMO_CENTER,
        zoom: NARROW_ZOOM,
        frame: NARROW_FRAME,
      },
      {
        media: null,
        center: DEMO_CENTER,
        zoom: WIDE_ZOOM,
        frame: WIDE_FRAME,
      },
    ],
  },
};

/**
 * The zoom the named frame opens at, for the viewport the browser is showing.
 *
 * Browser-only — it reads `matchMedia`.
 */
export function zoomForViewport(id: MapFrameId): number {
  const { variants } = MAP_FRAMES[id];
  const matched = variants.find(
    (v) => v.media !== null && window.matchMedia(v.media).matches,
  );
  const fallback =
    variants.find((v) => v.media === null) ?? variants[variants.length - 1];
  return (matched ?? fallback).zoom;
}

/**
 * Width the thumbnail is rendered at, in pixels.
 *
 * This is the frame's real blur control. The image is stretched to the width of
 * the box it fills, so the ratio between the two *is* the softening: at 160px
 * the narrow frame magnifies each source pixel ~2.2x and the wide one ~4x, so
 * arterial roads and park edges survive and the picture reads as the map it is
 * about to become rather than as fog. Raise it to sharpen; the cost is quadratic
 * in bytes and every one of them is inlined in the HTML.
 */
export const PLACEHOLDER_WIDTH = 160;

/** Quality the thumbnail is encoded at. Generous — a 160px image is cheap. */
export const PLACEHOLDER_QUALITY = 75;

/** The thumbnail's pixel size for a variant: {@link PLACEHOLDER_WIDTH} at the frame's aspect. */
export function placeholderSize(variant: MapFrameVariant) {
  return {
    width: PLACEHOLDER_WIDTH,
    height: Math.round(
      (PLACEHOLDER_WIDTH * variant.frame.height) / variant.frame.width,
    ),
  };
}

/** MapLibre's vector tile size. Zoom is defined against it: world = SIZE * 2^zoom. */
export const TILE_SIZE = 512;

/**
 * Web Mercator projection into the unit square, north-west origin.
 *
 * Exported because the placeholder generator crops its raster mosaic with the
 * same projection: if the two ever disagreed the picture would sit offset from
 * the map it dissolves into, which is the one failure this module exists to
 * prevent.
 */
export function projectMercator(lon: number, lat: number): [number, number] {
  return [
    (180 + lon) / 360,
    (180 -
      (180 / Math.PI) *
        Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))) /
      360,
  ];
}
