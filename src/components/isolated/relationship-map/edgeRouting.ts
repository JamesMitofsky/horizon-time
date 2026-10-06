/**
 * Lifted verbatim from the relationship map (lib/edgeRouting.ts).
 *
 * Edge routing — bow a straight edge into a quadratic Bézier that curves AROUND any
 * group disc lying in its path, so a person-to-person line never visibly slices through
 * an unrelated constellation.
 *
 * Tag→tag hierarchy edges are already crossing-free by layout construction (disjoint
 * angular cones in `buildTagLayout`); only PERSON-incident edges — whose endpoints are
 * dots offset from any disc centre — can cut a third disc. Those are the edges fed here.
 *
 * A single quadratic bows to ONE side, so the strong-but-not-absolute guarantee is: an
 * edge clears every obstacle that sits on one side of the chord. The pathological case
 * (discs straddling BOTH sides of a long chord) can still graze one — accepted as rare.
 * Callers MUST pre-filter `discs` to exclude the obstacles that contain either endpoint
 * (a dot's home disc + its ancestor discs), or the edge would bow against its own
 * container; see `bowPath` step 1.
 */

export interface Disc {
  id: string;
  x: number;
  y: number;
  r: number;
}

export interface Pt {
  x: number;
  y: number;
}

/** Squared distance from point P to segment AB (projection clamped to the segment). */
export const pointSegDist2 = (
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number => {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-9) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / len2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  const ex = px - cx;
  const ey = py - cy;
  return ex * ex + ey * ey;
};

/** Sampled point on the quadratic Bézier p0→C→p1 at parameter t∈[0,1]. */
const bezierAt = (t: number, p0: Pt, c: Pt, p1: Pt): Pt => {
  const u = 1 - t;
  const a = u * u;
  const b = 2 * u * t;
  const d = t * t;
  return { x: a * p0.x + b * c.x + d * p1.x, y: a * p0.y + b * c.y + d * p1.y };
};

const fmt = (n: number) => (Number.isFinite(n) ? n.toFixed(2) : "0");
const lineD = (p0: Pt, p1: Pt) =>
  `M ${fmt(p0.x)} ${fmt(p0.y)} L ${fmt(p1.x)} ${fmt(p1.y)}`;

const SAMPLES = 12;

/**
 * Build the SVG `d` for an edge p0→p1 that curves around `discs`.
 *
 * `discs` must already exclude any disc containing an endpoint (caller's exclusion rule).
 * Returns a straight `M..L..` when nothing obstructs (identical to the un-routed line, so
 * already-clear edges are unchanged and free). `margin` is added to every disc radius as
 * breathing room (world units).
 */
export const bowPath = (p0: Pt, p1: Pt, discs: Disc[], margin = 0): string => {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const L = Math.hypot(dx, dy);
  if (L < 1e-6) return lineD(p0, p1);

  // 1. Candidate obstacles: discs the straight chord actually penetrates (strict, so a
  //    disc merely grazed at its rim is not treated as a hit).
  const hits: { disc: Disc; pen: number; side: number; t: number }[] = [];
  const ux = dx / L;
  const uy = dy / L;
  for (const disc of discs) {
    const rr = disc.r + margin;
    const dist = Math.sqrt(
      pointSegDist2(disc.x, disc.y, p0.x, p0.y, p1.x, p1.y),
    );
    if (dist >= rr) continue;
    // Which side of the chord the centre sits on (sign of the 2D cross product), and where
    // it projects along the chord (for placing the control point near the worst obstacle).
    const side = Math.sign((disc.x - p0.x) * uy - (disc.y - p0.y) * ux) || 1;
    let t = ((disc.x - p0.x) * ux + (disc.y - p0.y) * uy) / L;
    t = t < 0.2 ? 0.2 : t > 0.8 ? 0.8 : t;
    hits.push({ disc, pen: rr - dist, side, t });
  }
  if (!hits.length) return lineD(p0, p1);

  // 2. Bow AWAY from the heavier obstacle mass: sum penetration per side, pick the lighter.
  let lh = 0;
  let rh = 0;
  for (const h of hits) {
    if (h.side < 0) lh += h.pen;
    else rh += h.pen;
  }
  const bowSign = lh <= rh ? -1 : 1; // bow toward the side with less penetration
  // Unit normal (left of the chord direction is (uy, -ux); apply the chosen sign).
  const nx = uy * bowSign;
  const ny = -ux * bowSign;

  // Anchor the control point near the worst (deepest) obstacle's projection along the chord.
  const worst = hits.reduce((a, b) => (b.pen > a.pen ? b : a), hits[0]);
  const anchor = bezierAt(
    worst.t,
    p0,
    { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 },
    p1,
  );
  const maxPen = hits.reduce((m, h) => Math.max(m, h.pen), 0);

  // 3. Grow the bow until the sampled curve clears every candidate (peak deviation ≈ off/2).
  let off = 2 * maxPen + 2 * Math.max(margin, 1);
  let c: Pt = { x: anchor.x + nx * off, y: anchor.y + ny * off };
  for (let iter = 0; iter < 4; iter++) {
    let clear = true;
    for (let s = 1; s < SAMPLES && clear; s++) {
      const pt = bezierAt(s / SAMPLES, p0, c, p1);
      for (const h of hits) {
        const rr = h.disc.r + margin;
        const ex = pt.x - h.disc.x;
        const ey = pt.y - h.disc.y;
        if (ex * ex + ey * ey < rr * rr) {
          clear = false;
          break;
        }
      }
    }
    if (clear) break;
    off *= 1.6;
    c = { x: anchor.x + nx * off, y: anchor.y + ny * off };
  }

  return `M ${fmt(p0.x)} ${fmt(p0.y)} Q ${fmt(c.x)} ${fmt(c.y)} ${fmt(p1.x)} ${fmt(p1.y)}`;
};
