import type { StyleSpecification } from "maplibre-gl";
import { CITY_FLAT_BASEMAP_STYLE } from "./basemap-style.generated";

/**
 * The basemap the café map draws on — lifted from the coffee tracker
 * (packages/ui/src/lib/basemap-style-city.ts), with the structural types it
 * shares with its generator (packages/ui/src/lib/basemap-style-transform.ts)
 * restated here, since the generator itself did not come over.
 *
 * An object, not a URL. Handing `<Map mapStyle>` an object means MapLibre starts
 * requesting tiles the moment it parses, instead of first fetching style.json and
 * then the TileJSON that style points at.
 *
 * The document is already missing the eight layers whose `maxzoom` puts them
 * below {@link CITY_BASEMAP_ZOOM_FLOOR} — ocean, continent and country labels
 * that cannot paint at city zoom — and with them the last layers referencing the
 * sprite sheet, so its two requests go too. That trimming happens in the
 * tracker's build, not here.
 *
 * Only valid on a map that cannot zoom out past that floor, which is why the
 * floor is exported beside it: a consumer must also apply it as `<Map minZoom>`,
 * or the missing world-scale labels become visible.
 */

/**
 * Below this the trimmed style is wrong — the layers that would carry a
 * zoomed-out map's labels are not in the document.
 *
 * A map fitted over more than one city would fall below this (DC to London is a
 * fit zoom of ~1) and would need the untrimmed world style instead.
 */
export const CITY_BASEMAP_ZOOM_FLOOR = 8;

export interface RawStyleLayer {
  id: string;
  type: string;
  source?: string;
  minzoom?: number;
  maxzoom?: number;
  layout?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface FlatVectorSource {
  type: "vector";
  tiles: string[];
  minzoom?: number;
  maxzoom?: number;
  bounds?: number[];
  attribution?: string;
}

export interface FlatBasemapStyle {
  version: number;
  sources: Record<string, FlatVectorSource>;
  sprite?: string;
  glyphs?: string;
  layers: RawStyleLayer[];
}

// Structural-to-maplibre handoff. The generated style is typed structurally
// (plain records of unknown), which is what lets a node script emit it without
// depending on maplibre's type surface; MapLibre's own StyleSpecification is a
// discriminated union over ~30 layer kinds that no structural type can satisfy,
// so the handoff is a cast — validated in the tracker by the guards in its
// transform and by basemap-style.spec.ts, which re-derives the file from
// vendored fixtures.
export const CITY_BASEMAP_STYLE =
  CITY_FLAT_BASEMAP_STYLE as unknown as StyleSpecification;
