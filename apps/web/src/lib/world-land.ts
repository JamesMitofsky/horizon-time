/**
 * The world's land, for the time zone map (time-zone-map.ts) to draw its
 * coastlines from: Natural Earth's at 1:110m, which is coarse enough to
 * come down in about 20 kB and fine enough that every country a zone is
 * kept in has its shape. The zone lookup can't stand in for it, as it is
 * built to name the zone at a place in as few bytes as it can, and draws
 * the line between land and sea a few degrees wide: whole seas, the
 * Mediterranean among them, are land to it.
 *
 * Browser-only, and loaded on demand with the map.
 */
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import land110m from "world-atlas/land-110m.json";
import { MAP_COLUMNS, MAP_ROWS, mapPoint } from "./time-zone-map";

/** The land as an SVG path, in the map's own units of one cell. */
export function landPath(): string {
  const topology = land110m as unknown as Topology<{
    land: GeometryCollection;
  }>;
  const { features } = feature(topology, topology.objects.land);
  let path = "";
  for (const { geometry } of features) {
    const polygons =
      geometry.type === "Polygon"
        ? [geometry.coordinates]
        : geometry.type === "MultiPolygon"
          ? geometry.coordinates
          : [];
    for (const rings of polygons)
      for (const ring of rings) path += ringPaths(ring);
  }
  return path;
}

/** A ring as SVG subpaths. Natural Earth leaves the rings that cross the
    antimeridian whole, for a renderer that works on the sphere, so on a
    flat map such a ring (Chukotka's, Fiji's) would leap from one edge to
    the other and back, drawing a line across the world. Its longitudes are
    unwrapped instead, each kept within half a turn of the one before, so
    it runs on past the map's edge; and it is drawn again a world's width
    over, so the part past one edge shows at the other, the frame cutting
    both. */
function ringPaths(ring: number[][]): string {
  let previous = ring[0][0];
  let shift = 0;
  let west = Infinity;
  let east = -Infinity;
  const points = ring.map(([longitude, latitude]) => {
    shift += Math.round((previous - longitude) / 360) * 360;
    previous = longitude;
    const unwrapped = longitude + shift;
    west = Math.min(west, unwrapped);
    east = Math.max(east, unwrapped);
    return mapPoint(latitude, unwrapped);
  });
  const draw = (offset: number) =>
    points
      .map(
        ({ x, y }, i) =>
          `${i ? "L" : "M"}${(x + offset).toFixed(1)} ${y.toFixed(1)}`,
      )
      .join("") + "z";
  let path = draw(0);
  if (east > 180) path += draw(-MAP_COLUMNS);
  if (west < -180) path += draw(MAP_COLUMNS);
  return path;
}

/** Which of the map's cells the land touches at all, one byte to a cell in
    the map's order: rasterised from `path` a pixel to a cell, so a cell
    with any coast in it counts, and an island smaller than a cell still
    holds its zone. */
export function landCells(path: string): Uint8Array {
  const canvas = document.createElement("canvas");
  canvas.width = MAP_COLUMNS;
  canvas.height = MAP_ROWS;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const cells = new Uint8Array(MAP_COLUMNS * MAP_ROWS);
  if (!context) return cells.fill(1);
  context.fill(new Path2D(path));
  const { data } = context.getImageData(0, 0, MAP_COLUMNS, MAP_ROWS);
  for (let i = 0; i < cells.length; i++) cells[i] = data[i * 4 + 3] > 0 ? 1 : 0;
  return cells;
}
