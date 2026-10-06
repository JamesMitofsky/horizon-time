/**
 * The fixed opening view of every map on the site, and the box it opens into.
 *
 * This module is the contract between three things that must agree exactly:
 * `scripts/build-map-placeholders.ts`, which renders a picture of that opening
 * view at build time; `MapFrame.astro`, which paints that picture while MapLibre
 * is still downloading; and the map island itself, which reads its opening
 * centre and zoom back out of here rather than restating them. If any two of
 * them disagree about where a map opens, the hand-off from picture to live map
 * reads as a jump instead of a dissolve.
 *
 * It is only possible to pre-render a frame because the view is known before the
 * data is: the bike-parking and printer maps open on a hard-coded centre and
 * zoom. The favourite-places map does not — it fits itself to whichever places
 * survive the current filters, after a round of client-side geocoding — so it
 * declares `placeholder: false` and gets a frame with paper and a spinner but no
 * picture. There is no honest first frame to draw for a view that is not decided
 * until the data lands.
 */

/** Identifies one map *in one place on the site*. */
export type MapFrameId = "bike-parking" | "gw-printers" | "favorite-places";

export type MapFrameVariant = {
  /**
   * The media query that selects this variant, or `null` for the fallback.
   *
   * `MapFrame.astro` feeds these to a `<picture>`, so the browser resolves the
   * breakpoint in the HTML parser — before any of the island's JS exists to make
   * the choice itself. Listed mobile-first: `<picture>` takes the first
   * `<source>` that matches.
   */
  media: string | null;
  /** [lat, lon] — the exact centre the map opens on. */
  center: [number, number];
  /** The exact zoom the map opens on, for viewports this variant matches. */
  zoom: number;
  /**
   * The frame's CSS pixel size at a representative viewport of this variant.
   *
   * This fixes how much *ground* the pre-rendered image covers: the generator
   * renders exactly this box at {@link zoom}. It is not what sizes the frame on
   * the page — see {@link css} — but the two have to describe the same shape,
   * which is why they live side by side rather than one in a component and one
   * here.
   *
   * The width is only representative. At a wider viewport the frame is the same
   * shape but bigger, so the image scales up while the map holds {@link zoom}
   * and reveals more ground. That residual is uniform across both axes, and it
   * is seen through the frame's glass.
   */
  frame: { width: number; height: number };
  /**
   * CSS declarations that size the frame box at this breakpoint.
   *
   * Stated here rather than left to the caller because a height in the caller
   * and a reference size in this file are two numbers free to drift apart, and
   * nothing catches it when they do — the thumbnail is `object-fit: cover`d, so
   * it silently crops rather than complaining.
   *
   * A raw declaration string rather than a computed `aspect-ratio` because the
   * maps genuinely want different sizing rules: the two DC maps are a fixed
   * height at every width, while the world map is a ratio with a floor. Deriving
   * `aspect-ratio` from {@link frame} for all of them would have made the DC
   * maps grow to over 1400px tall at the awkward widths between the phone and
   * desktop variants.
   */
  css: string;
};

export type MapFrameSpec = {
  /** Human note about which component and which post this frame belongs to. */
  description: string;
  /**
   * Whether this frame has a pre-rendered picture of its opening view.
   *
   * `false` for any map whose opening view is decided by data it has not fetched
   * yet. Such a frame still gets its paper, its spinner and its sizing — it just
   * has nothing truthful to show underneath.
   */
  placeholder: boolean;
  variants: MapFrameVariant[];
};

/** The bike map's opening view: the White House, with the racks around it. */
const WHITE_HOUSE: [number, number] = [38.8951, -77.0369];
/** Mirrors the Foggy Bottom entry in `PrinterMap.svelte`'s `CAMPUSES`. */
const FOGGY_BOTTOM: [number, number] = [38.898899, -77.047634];

/**
 * Content width of a post's column at a given viewport width.
 *
 * `ArticleDetail.astro` lays every post out in `page-column`, so 800px capped,
 * less 20px of padding on each side. All three maps sit in that column.
 */
const columnWidth = (viewportWidth: number) =>
  Math.min(viewportWidth, 800) - 40;

/** The phone variant, measured at a 390px-wide device. */
const NARROW_WIDTH = columnWidth(390);
/** The desktop variant, at any viewport wide enough to hit the column's cap. */
const WIDE_WIDTH = columnWidth(1280);
/** Both DC maps stand this tall at every width — see `css` below. */
const DC_MAP_HEIGHT = 750;

/** The breakpoint the two DC maps switch thumbnails at. */
const NARROW_MEDIA = "(max-width: 767px)";

/** The two DC maps are the same box; only their centre and zoom differ. */
function dcVariants(center: [number, number], zoom: number): MapFrameVariant[] {
  const css = `height:${DC_MAP_HEIGHT}px`;
  return [
    {
      media: NARROW_MEDIA,
      center,
      zoom,
      frame: { width: NARROW_WIDTH, height: DC_MAP_HEIGHT },
      css,
    },
    {
      media: null,
      center,
      zoom,
      frame: { width: WIDE_WIDTH, height: DC_MAP_HEIGHT },
      css,
    },
  ];
}

export const MAP_FRAMES: Record<MapFrameId, MapFrameSpec> = {
  "bike-parking": {
    description: "BikeParkingMap in posts/stuff/bike-parking.mdx",
    placeholder: true,
    variants: dcVariants(WHITE_HOUSE, 14),
  },
  "gw-printers": {
    description: "PrinterMap in posts/stuff/printers.mdx",
    placeholder: true,
    variants: dcVariants(FOGGY_BOTTOM, 17),
  },
  "favorite-places": {
    description: "FavoritePlacesMap in posts/stuff/favorite-places.mdx",
    // Opens by fitting to the filtered, client-geocoded place set — no view is
    // known at build time. Paper and spinner only.
    placeholder: false,
    variants: [
      {
        media: null,
        center: [20, 0],
        zoom: 1,
        frame: { width: WIDE_WIDTH, height: Math.round(WIDE_WIDTH / 2) },
        css: "aspect-ratio:2/1;min-height:24rem",
      },
    ],
  },
};

/**
 * Width, in pixels, of the pre-rendered frame — a thumbnail, not a picture.
 *
 * This is the frame's real blur control. The image is stretched to the width of
 * the box it fills, so the ratio between the two *is* the softening: at 160px a
 * phone frame magnifies each source pixel ~2.2x and a desktop frame ~4.75x, so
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

/**
 * The centre and zoom the named frame opens at, for the viewport the browser is
 * showing.
 *
 * The runtime half of the resolution `MapFrame` hands to the HTML parser: the
 * `<picture>` picks its thumbnail by walking the same media strings this does. A
 * component calling this cannot open on a different view from the picture it
 * dissolves out of, which is exactly what happens when it restates the numbers
 * itself. Browser-only — it reads `matchMedia`.
 */
export function viewForViewport(id: MapFrameId): {
  center: [number, number];
  zoom: number;
} {
  const { variants } = MAP_FRAMES[id];
  const matched = variants.find(
    (v) => v.media !== null && window.matchMedia(v.media).matches,
  );
  const fallback =
    variants.find((v) => v.media === null) ?? variants[variants.length - 1];
  const { center, zoom } = matched ?? fallback;
  return { center, zoom };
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

/**
 * The basemap's own background colour — `background-color` of the `background`
 * layer in `map-style.json`.
 *
 * The loading frame paints this behind the thumbnail so the first frame is never
 * the page showing through wherever the image has not decoded yet, and so what
 * the reveal dissolves *from* is the same paper the live map draws on.
 */
export const BASEMAP_BACKGROUND = "#fbf8f3";
