/**
 * A world map of time zones, for choosing one by where it is: every
 * half-degree cell the land touches, named with the zone the lookup that
 * names a place's zone (time-zone-at.ts) gives its centre. The zones' shapes
 * are as coarse as the cells, about 55 km, which is plenty for seeing which
 * part of the world a zone covers; their coasts are the land's own
 * (world-land.ts), which the map clips them to.
 *
 * Plate carrée, from 84°N, past the last land, to 60°S, above all but the
 * tip of Antarctica, whose zones are research stations' rather than
 * anyone's clock to plan by.
 *
 * Browser-only in practice. The lookup and the land are handed in rather
 * than imported, as both are fetched on demand.
 */
import { canonicalTimeZone, isTimeZone } from "./zoned-time";

const STEP = 0.5;
const NORTH = 84;
const SOUTH = -60;

export const MAP_COLUMNS = 360 / STEP;
export const MAP_ROWS = (NORTH - SOUTH) / STEP;

export interface TimeZoneMap {
  /** The zone each cell names, as an index into `zones`, row by row from
      the north-west corner; 0 is sea. */
  cells: Uint16Array;
  /** The zones the cells name, with `""` at 0 for the sea. */
  zones: string[];
}

export interface Cell {
  column: number;
  row: number;
}

/** Where a place falls on the map, in its units of one cell from the
    north-west corner. */
export const mapPoint = (latitude: number, longitude: number) => ({
  x: (longitude + 180) / STEP,
  y: (NORTH - latitude) / STEP,
});

/** The place at a point on the map, in its units of one cell: the inverse
    of `mapPoint`. */
export const mapPlace = (x: number, y: number) => ({
  latitude: NORTH - y * STEP,
  longitude: -180 + x * STEP,
});

/** A cell's centre, in degrees. */
export const cellPlace = ({ column, row }: Cell) => ({
  latitude: NORTH - (row + 0.5) * STEP,
  longitude: -180 + (column + 0.5) * STEP,
});

/** The cell a place falls in, or null off the map's edge. */
export function cellAt(latitude: number, longitude: number): Cell | null {
  const row = Math.floor((NORTH - latitude) / STEP);
  if (row < 0 || row >= MAP_ROWS) return null;
  const column = Math.floor(((((longitude + 180) % 360) + 360) % 360) / STEP);
  return { column, row };
}

/** The map, from `lookup`, which names the zone at a place (tz-lookup's),
    asked only of the cells `land` marks (world-land.ts's `landCells`). The
    lookup's own line between land and sea is a few degrees wide, so it is
    asked nothing at sea, and the `Etc/` offsets it gives the open ocean are
    left as sea too. */
export function buildTimeZoneMap(
  lookup: (latitude: number, longitude: number) => string,
  land: Uint8Array,
): TimeZoneMap {
  const cells = new Uint16Array(MAP_COLUMNS * MAP_ROWS);
  const zones = [""];
  const ids = new Map<string, number>();
  /* The lookup's names, as this runtime spells them (`Asia/Kolkata` is
     `Asia/Calcutta` to Chrome), so a zone on the map is the same string as
     the one kept for it (kept-time-zones.ts) and the one a link names. */
  const names = new Map<string, string>();
  for (let row = 0; row < MAP_ROWS; row++) {
    for (let column = 0; column < MAP_COLUMNS; column++) {
      if (!land[row * MAP_COLUMNS + column]) continue;
      const { latitude, longitude } = cellPlace({ column, row });
      let zone: string;
      try {
        zone = lookup(latitude, longitude);
      } catch {
        continue;
      }
      if (zone.startsWith("Etc/")) continue;
      let name = names.get(zone);
      if (name === undefined)
        names.set(zone, (name = canonicalTimeZone(zone) ?? zone));
      let id = ids.get(name);
      if (id === undefined) {
        id = zones.push(name) - 1;
        ids.set(name, id);
      }
      cells[row * MAP_COLUMNS + column] = id;
    }
  }
  return { cells, zones };
}

/* Asked as the pointer moves, so each zone is asked once. */
const readable = new Map<string, boolean>();

/** The zone a cell names, or null for the sea and for a zone this
    runtime's `Intl` can't read a time in, which no link could name. */
export function zoneOfCell(map: TimeZoneMap, { column, row }: Cell) {
  const zone = map.zones[map.cells[row * MAP_COLUMNS + column]];
  if (!zone) return null;
  let known = readable.get(zone);
  if (known === undefined) readable.set(zone, (known = isTimeZone(zone)));
  return known ? zone : null;
}

/** An SVG path covering every cell whose zone `includes` admits, in the
    map's own units of one cell: each row's runs of such cells as one
    rectangle apiece. */
export function cellsPath(
  map: TimeZoneMap,
  includes: (zone: string) => boolean,
): string {
  const admitted = map.zones.map((zone, id) => id !== 0 && includes(zone));
  let path = "";
  for (let row = 0; row < MAP_ROWS; row++) {
    let start = -1;
    for (let column = 0; column <= MAP_COLUMNS; column++) {
      const inside =
        column < MAP_COLUMNS && admitted[map.cells[row * MAP_COLUMNS + column]];
      if (inside && start === -1) start = column;
      else if (!inside && start !== -1) {
        const width = column - start;
        path += `M${start} ${row}h${width}v1h-${width}z`;
        start = -1;
      }
    }
  }
  return path;
}

/** Where to mark a zone on the map: the cell of its own nearest the middle
    of all of them, so a zone shaped like a crescent is marked on itself.
    Its middle is a mean of directions rather than of longitudes, so a zone
    across the antimeridian is marked on it rather than half a world away.
    Null for a zone too small to fill a cell of its own. */
export function zoneMark(map: TimeZoneMap, zone: string): Cell | null {
  const id = map.zones.indexOf(zone);
  if (id <= 0) return null;
  let count = 0;
  let rows = 0;
  let x = 0;
  let y = 0;
  const angle = (column: number) =>
    ((column + 0.5) / MAP_COLUMNS) * 2 * Math.PI;
  for (let i = 0; i < map.cells.length; i++) {
    if (map.cells[i] !== id) continue;
    count++;
    rows += Math.floor(i / MAP_COLUMNS);
    x += Math.cos(angle(i % MAP_COLUMNS));
    y += Math.sin(angle(i % MAP_COLUMNS));
  }
  if (!count) return null;
  const middleRow = rows / count;
  const middleColumn =
    ((((Math.atan2(y, x) / (2 * Math.PI)) * MAP_COLUMNS) % MAP_COLUMNS) +
      MAP_COLUMNS) %
    MAP_COLUMNS;
  let best: Cell | null = null;
  let bestDistance = Infinity;
  for (let i = 0; i < map.cells.length; i++) {
    if (map.cells[i] !== id) continue;
    const row = Math.floor(i / MAP_COLUMNS);
    const column = i % MAP_COLUMNS;
    const across = Math.abs(column - middleColumn);
    const dx = Math.min(across, MAP_COLUMNS - across);
    const distance = dx * dx + (row - middleRow) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = { column, row };
    }
  }
  return best;
}
