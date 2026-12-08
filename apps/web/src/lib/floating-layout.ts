/**
 * Where the floating documents stand (FloatingDocuments.svelte): sheets of
 * paper scattered across the sky around the page's title, none covering
 * another, or, where the window can't hold them all apart, a plain grid that
 * scrolls.
 *
 * Pure, with no DOM: the island measures the window and the title's plate and
 * hands them in, and this works out the rest, in pixels, with the origin at
 * the window's centre. The same window, count and seed always give the same
 * picture, so a page keeps its arrangement while it is open and deals a new
 * one on the next visit, when the island draws a new seed.
 *
 * The method is subtractive. A sheet may stand anywhere its whole drifting,
 * tilted box stays inside the window and off every blocked rectangle (the
 * plate). Those positions are sampled on a lattice, and the sheets are dealt
 * onto them by best-candidate sampling: each is the best of a few random free
 * positions, the one furthest from those already taken, which spreads them
 * across the window without the rows of a grid. Sheets start as large as the
 * window allows and shrink until every one can stand apart from the rest with
 * room to spare. The size depends only on the window and how many there are,
 * so it never changes while the page is open.
 */

/** A4, height over width: every document is a sheet of paper. */
export const A4 = 297 / 210;

/** The widest a sheet is drawn, in px. */
const CARD_MAX = 224;
/** The narrowest, below which its words can't be read; smaller than this and
    the sheets are stacked in a grid instead. */
const CARD_MIN = 120;
/** A sheet's width ceiling as a share of the window's width, and its height's
    as a share of the window's height. */
const CARD_W_FRAC = 0.5;
const CARD_H_FRAC = 0.62;
/** Each step a sheet shrinks by while looking for a size that fits. */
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
/** How much more room than touching distance a size must leave each sheet.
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

/** Where one sheet stands: its centre's offset from the window's centre, in
    px, its lean in degrees, and the drift it floats with, as CSS custom
    properties for the keyframes to read. */
export interface Place {
  x: number;
  y: number;
  tilt: number;
  drift: string;
}

export type FloatingLayout =
  | { mode: "scatter"; cardW: number; cardH: number; places: Place[] }
  | { mode: "stack" };

interface Point {
  x: number;
  y: number;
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
function sweptHalf(cardW: number, cardH: number): Point {
  const rad = ((TILT_DEG + DRIFT_DEG) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: (cardW * cos + cardH * sin) / 2 + DRIFT_REM * REM_PX,
    y: (cardH * cos + cardW * sin) / 2 + DRIFT_REM * REM_PX,
  };
}

/** Every lattice position a sheet's centre may take at this size, and how far
    apart two centres must be for their sheets to clear each other. */
function space(field: Field, cardW: number) {
  const half = sweptHalf(cardW, cardW * A4);
  const reachX = field.width / 2 - half.x - EDGE_PAD;
  const reachY = field.height / 2 - half.y - EDGE_PAD;
  const apart = { x: 2 * half.x + GAP, y: 2 * half.y + GAP };
  if (reachX < 0 || reachY < 0) return { free: [] as Point[], apart };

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
  return { free, apart };
}

/** How far apart two centres are, as the larger of the two axes' gaps, each
    in units of the distance at which two sheets stop overlapping on that
    axis: 1 or more, and the sheets clear each other. */
function distanceIn(apart: Point) {
  return (a: Point, b: Point) =>
    Math.max(Math.abs(a.x - b.x) / apart.x, Math.abs(a.y - b.y) / apart.y);
}

/** Up to `n` positions no two of which are closer than `apart`, each the free
    one furthest from those before it, starting from the furthest corner.
    Deterministic, and as tight as this greedy packs, so it is what decides
    whether a size fits; but it lines the sheets up in rows, which is why they
    are scattered instead (`scatter`) once a size is chosen. */
function spread(free: Point[], n: number, apart: Point): Point[] {
  if (free.length === 0 || n <= 0) return [];
  const distance = distanceIn(apart);
  const near = free.map(() => Number.POSITIVE_INFINITY);
  let best = 0;
  for (let j = 1; j < free.length; j++) {
    const a = free[j];
    const b = free[best];
    if (a.x * a.x + a.y * a.y > b.x * b.x + b.y * b.y) best = j;
  }
  const picked: Point[] = [];
  while (picked.length < n && near[best] >= 1) {
    const chosen = free[best];
    picked.push(chosen);
    near[best] = -1;
    for (let j = 0; j < free.length; j++) {
      if (near[j] >= 0) near[j] = Math.min(near[j], distance(free[j], chosen));
    }
    best = 0;
    for (let j = 1; j < free.length; j++) if (near[j] > near[best]) best = j;
  }
  return picked;
}

/** Up to `n` positions no two closer than `apart`, each the best of a few
    random free ones: the one furthest from those already taken (Mitchell's
    best-candidate sampling). Fewer than `n` when the ones it happened to take
    leave no room for the rest; the caller tries again. */
function scatter(
  free: Point[],
  n: number,
  apart: Point,
  rnd: () => number,
): Point[] {
  const distance = distanceIn(apart);
  const near = free.map(() => Number.POSITIVE_INFINITY);
  const picked: Point[] = [];
  while (picked.length < n) {
    const open: number[] = [];
    for (let j = 0; j < free.length; j++) if (near[j] >= 1) open.push(j);
    if (open.length === 0) break;
    let best = open[Math.floor(rnd() * open.length)];
    for (let c = 1; c < CANDIDATES; c++) {
      const j = open[Math.floor(rnd() * open.length)];
      if (near[j] > near[best]) best = j;
    }
    const chosen = free[best];
    picked.push(chosen);
    near[best] = -1;
    for (let j = 0; j < free.length; j++) {
      if (near[j] >= 0) near[j] = Math.min(near[j], distance(free[j], chosen));
    }
  }
  return picked;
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
 * Lay out `count` sheets in `field`, dealt by `seed`: scattered, as large as
 * they can be while every one stands clear of the rest, or stacked in a grid
 * where even the smallest sheets can't all stand apart.
 */
export function layOut(
  field: Field,
  count: number,
  seed: number,
): FloatingLayout {
  if (count === 0) return { mode: "scatter", cardW: 0, cardH: 0, places: [] };
  const ceiling = Math.min(
    CARD_MAX,
    field.width * CARD_W_FRAC,
    (field.height * CARD_H_FRAC) / A4,
  );
  for (let w = ceiling; w >= CARD_MIN; w -= SHRINK_STEP) {
    const { free, apart } = space(field, w);
    const roomy = { x: apart.x * SLACK, y: apart.y * SLACK };
    if (spread(free, count, roomy).length < count) continue;

    const rnd = mulberry32(seed);
    let points: Point[] = [];
    for (let t = 0; t < TRIES && points.length < count; t++) {
      points = scatter(free, count, apart, rnd);
    }
    /* The size was chosen so this spread fits, so it stands in when every
       scatter happened to paint itself into a corner. */
    if (points.length < count) points = spread(free, count, apart);
    return {
      mode: "scatter",
      cardW: w,
      cardH: w * A4,
      places: points.map((p) => ({
        ...p,
        tilt: (rnd() * 2 - 1) * TILT_DEG,
        drift: driftStyle(rnd),
      })),
    };
  }
  return { mode: "stack" };
}
