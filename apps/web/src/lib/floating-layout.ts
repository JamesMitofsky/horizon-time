/**
 * Where the floating documents stand (FloatingDocuments.svelte): sheets of
 * paper scattered across the sky around the page's search, none covering
 * another, or, where the window can't hold them all apart, a plain grid that
 * scrolls.
 *
 * Every sheet has its own shape, its picture's (DocumentSheet.svelte's
 * `sheetAspect`), so the sheets are given one area between them rather than
 * one width: a wide picture makes a wide, low sheet and a tall one a narrow,
 * high one, and neither outweighs the other.
 *
 * Pure, with no DOM: the island measures the window and the search field and
 * hands them in, with each sheet's shape, and this works out the rest, in
 * pixels, with the origin at the window's centre. The same window, shapes
 * and seed always give the same picture. The seed is drawn from the
 * documents themselves (`seedFor`), so every visit deals them the same way
 * until a document is added, removed or renamed.
 *
 * The method is subtractive. A sheet may stand anywhere its whole drifting,
 * tilted box stays inside the window, off every blocked rectangle (the
 * search field) and clear of the sheets already standing. Those positions
 * are sampled on a lattice, and the sheets are dealt onto them, largest
 * first, by best-candidate sampling: each is the best of a few random free
 * positions, the one furthest from those already taken, which spreads them
 * across the window without the rows of a grid. Sheets start as large as the
 * window allows and shrink until every one can stand apart from the rest
 * with room to spare. The size depends only on the window and the shapes, so
 * it never changes while the page is open.
 */

import { itemAt } from "./item-at";

/** The largest area a sheet is given, as the side of the square it would
    make, in px: about a 224px-wide sheet of A4. */
const SIDE_MAX = 266;
/** The smallest width a sheet may be drawn at, below which its title can't be
    read; smaller than this and the sheets are stacked in a grid instead. */
const WIDTH_MIN = 112;
/** A sheet's width ceiling as a share of the window's width, and its height's
    as a share of the window's height. */
const WIDTH_FRAC = 0.5;
const HEIGHT_FRAC = 0.62;
/** Each step the sheets' side shrinks by while looking for a size that fits. */
const SHRINK_STEP = 8;

/** The most a sheet leans as it stands, either way, in degrees. Squared to the
    window, sheets read as documents filed in rows; the lean is most of what
    makes them read as paper adrift. */
const TILT_DEG = 3;
/** How far the ambient drift moves a sheet, either way: translated by up to
    DRIFT_REM and turned by up to DRIFT_DEG beyond its lean. The placement
    budgets for the box a sheet sweeps while drifting, or one resting flush
    against the edge would drift over it. */
const DRIFT_REM = 0.6;
const DRIFT_DEG = 1.5;
const REM_PX = 16;

/** Clearance from the window's edge, and from a blocked rectangle. */
const EDGE_PAD = 8;
const BLOCK_PAD = 12;
/** Air between two sheets, beyond what their drift and lean already take. */
const GAP = 16;
/** How much more room than touching distance a size must leave the sheets.
    Sized for exactly touching, the only arrangement that fits is a grid; the
    spare room is what lets the sheets scatter. */
const SLACK = 1.2;
/** Spacing of the lattice of candidate positions, in px. */
const SLOT_STEP = 16;
/** Random free positions weighed for each sheet, and scatters tried before
    falling back to the spread that always fits. */
const CANDIDATES = 24;
const TRIES = 8;

/** A rectangle, in viewport pixels (what `getBoundingClientRect` gives). */
export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The window, and what in it no sheet may cover. */
export interface Field {
  width: number;
  height: number;
  blocks: Rect[];
}

/** Where one sheet stands and how big it is: its centre's offset from the
    window's centre, its width and height, in px, its lean in degrees, and the
    drift it floats with, as CSS custom properties for the keyframes to read. */
export interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
  tilt: number;
  drift: string;
}

/** Each sheet's place, in the order the shapes were given. */
export type FloatingLayout =
  { mode: "scatter"; places: Place[] } | { mode: "stack" };

interface Point {
  x: number;
  y: number;
}

/** A sheet at one size: its width and height, and half the box it sweeps. */
interface Sheet {
  width: number;
  height: number;
  half: Point;
}

/** A seed for a set of sheets, from their ids in order (32-bit FNV-1a): the
    same ids always give the same seed, so the same documents are dealt the
    same way on every visit, and any change to them deals them afresh. */
export function seedFor(ids: string[]): number {
  let hash = 0x811c9dc5;
  for (const char of ids.join("\n")) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** A deterministic random stream, so a seed always deals the same picture. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Half the box a sheet sweeps: its own box turned by its largest lean and
    drift, which is wider and taller than the upright box, plus the drift's
    reach. */
function sweptHalf(width: number, height: number): Point {
  const rad = ((TILT_DEG + DRIFT_DEG) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: (width * cos + height * sin) / 2 + DRIFT_REM * REM_PX,
    y: (height * cos + width * sin) / 2 + DRIFT_REM * REM_PX,
  };
}

/** Every sheet at side `side`: the width and height that give a sheet of
    shape `aspect` (height over width) the area of a `side`-square. */
function sheetsAt(aspects: number[], side: number): Sheet[] {
  return aspects.map((aspect) => {
    const width = side / Math.sqrt(aspect);
    const height = side * Math.sqrt(aspect);
    return { width, height, half: sweptHalf(width, height) };
  });
}

/** Every lattice position a sheet's centre may take in the window, off the
    blocked rectangles, before any other sheet is placed. */
function freeFor(field: Field, sheet: Sheet): Point[] {
  const { half } = sheet;
  const reachX = field.width / 2 - half.x - EDGE_PAD;
  const reachY = field.height / 2 - half.y - EDGE_PAD;
  if (reachX < 0 || reachY < 0) return [];

  /* Each blocked rectangle, in centre-origin coordinates, grown by the
     sheet's half-size: a centre inside it is a sheet covering the block. */
  const blocked = field.blocks.map((b) => ({
    x0: b.left - field.width / 2 - half.x - BLOCK_PAD,
    x1: b.left + b.width - field.width / 2 + half.x + BLOCK_PAD,
    y0: b.top - field.height / 2 - half.y - BLOCK_PAD,
    y1: b.top + b.height - field.height / 2 + half.y + BLOCK_PAD,
  }));

  const free: Point[] = [];
  const nx = Math.max(1, Math.floor((2 * reachX) / SLOT_STEP));
  const ny = Math.max(1, Math.floor((2 * reachY) / SLOT_STEP));
  for (let i = 0; i <= nx; i++) {
    const x = -reachX + (i * 2 * reachX) / nx;
    for (let j = 0; j <= ny; j++) {
      const y = -reachY + (j * 2 * reachY) / ny;
      if (blocked.some((r) => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1)) {
        continue;
      }
      free.push({ x, y });
    }
  }
  return free;
}

/** How far apart two sheets' centres are, as the larger of the two axes'
    gaps, each in units of the distance at which the two stop overlapping on
    that axis: 1 or more, and they clear each other. */
function distance(a: Sheet, p: Point, b: Sheet, q: Point): number {
  return Math.max(
    Math.abs(p.x - q.x) / (a.half.x + b.half.x + GAP),
    Math.abs(p.y - q.y) / (a.half.y + b.half.y + GAP),
  );
}

/** How far `p` stands for `sheet` from the nearest sheet already placed:
    infinitely far when none is. */
function nearest(
  sheet: Sheet,
  p: Point,
  placed: readonly { sheet: Sheet; at: Point }[],
): number {
  let near = Number.POSITIVE_INFINITY;
  for (const q of placed)
    near = Math.min(near, distance(sheet, p, q.sheet, q.at));
  return near;
}

/**
 * A place for every sheet, largest first, none closer to another than
 * `room` (1 is touching), or null where one finds no room. With `rnd`, each
 * is the best of a few random free positions; without, deterministically the
 * free one furthest from those before it, the first in the furthest corner.
 * That one packs as tightly as this greedy can, so it is what decides
 * whether a size fits; but it lines the sheets up in rows, which is why they
 * are dealt at random instead once a size is chosen.
 */
function deal(
  field: Field,
  sheets: Sheet[],
  room: number,
  rnd: (() => number) | null,
): Point[] | null {
  const area = ({ half }: Sheet) => half.x * half.y;
  const order = sheets
    .map((sheet, i) => ({ sheet, i }))
    .sort((a, b) => area(b.sheet) - area(a.sheet) || a.i - b.i);
  const placed: { sheet: Sheet; i: number; at: Point }[] = [];
  for (const { sheet, i } of order) {
    const open = freeFor(field, sheet)
      .map((p) => ({ p, near: nearest(sheet, p, placed) }))
      .filter((c) => c.near >= room);
    const pick = () => itemAt(open, Math.floor((rnd?.() ?? 0) * open.length));
    if (open.length === 0) return null;
    let best = pick();
    if (rnd) {
      for (let c = 1; c < CANDIDATES; c++) {
        const other = pick();
        if (other.near > best.near) best = other;
      }
    } else {
      for (const c of open) {
        const further =
          c.near > best.near ||
          (c.near === best.near &&
            c.p.x * c.p.x + c.p.y * c.p.y >
              best.p.x * best.p.x + best.p.y * best.p.y);
        if (further) best = c;
      }
    }
    placed.push({ sheet, i, at: best.p });
  }
  // Every sheet was placed, or the deal gave up above: back in their order.
  return placed.sort((a, b) => a.i - b.i).map(({ at }) => at);
}

/** A sheet's ambient drift, as the custom properties its keyframes read. */
function driftStyle(rnd: () => number): string {
  const either = (max: number) => (rnd() * 2 - 1) * max;
  return [
    `--ddx:${either(DRIFT_REM).toFixed(2)}rem`,
    `--ddy:${either(DRIFT_REM).toFixed(2)}rem`,
    `--drot:${either(DRIFT_DEG).toFixed(2)}deg`,
    `--dur:${(6 + rnd() * 5).toFixed(2)}s`,
    `--delay:${(rnd() * -6).toFixed(2)}s`,
  ].join(";");
}

/**
 * Lay out sheets of the given shapes (each its height over its width) in
 * `field`, dealt by `seed`: scattered, as large as they can be while every
 * one stands clear of the rest, or stacked in a grid where even the smallest
 * can't all stand apart.
 */
export function layOut(
  field: Field,
  aspects: number[],
  seed: number,
): FloatingLayout {
  if (aspects.length === 0) return { mode: "scatter", places: [] };

  /* The largest side at which no sheet outgrows its share of the window. */
  const ceiling = Math.min(
    SIDE_MAX,
    ...aspects.map((aspect) =>
      Math.min(
        field.width * WIDTH_FRAC * Math.sqrt(aspect),
        (field.height * HEIGHT_FRAC) / Math.sqrt(aspect),
      ),
    ),
  );
  for (let side = ceiling; side > 0; side -= SHRINK_STEP) {
    const sheets = sheetsAt(aspects, side);
    if (sheets.some((sheet) => sheet.width < WIDTH_MIN)) break;
    const roomy = deal(field, sheets, SLACK, null);
    if (!roomy) continue;

    const rnd = mulberry32(seed);
    let points: Point[] | null = null;
    for (let t = 0; t < TRIES && !points; t++) {
      points = deal(field, sheets, 1, rnd);
    }
    /* The size was chosen so the roomy deal fits, so it stands in when every
       random one happened to paint itself into a corner. */
    const chosen = points ?? roomy;
    return {
      mode: "scatter",
      places: chosen.map((p, i) => ({
        ...p,
        width: itemAt(sheets, i).width,
        height: itemAt(sheets, i).height,
        tilt: (rnd() * 2 - 1) * TILT_DEG,
        drift: driftStyle(rnd),
      })),
    };
  }
  return { mode: "stack" };
}
