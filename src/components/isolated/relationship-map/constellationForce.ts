/**
 * Lifted from the relationship map (lib/constellationForce.ts) — the pure layout +
 * camera maths behind the constellation map. No framework, no DOM, no colour: just
 * the geometry the view feeds its nodes through and the projection it renders with.
 *
 * Copied as-is apart from two removals: the d3-force simulation model (`buildSimGraph`
 * and friends, which only existed to settle person-attached satellites — the demo graph
 * has none, so the port is fully analytic) and the level-of-detail opacity ramp, which
 * had already collapsed to a constant in the original.
 *
 * Depth drives everything. A node's *world* radius halves every level down (`DECAY`),
 * so a child is half its parent's size and sits proportionally closer. On screen a node
 * occupies `worldRadius * camera.k` pixels, so zooming in is the only way to bring
 * deeper levels above the legibility threshold.
 */

// ── Tunables ─────────────────────────────────────────────────────────────────
export const BASE_R = 140; // world radius of a root (depth 0) tag
export const DECAY = 0.5; // radius/spacing multiplier per level down
export const PERSON_R = 9; // world radius of a person dot (constant across depth)
export const GLOW_SCALE = 2.7; // nebula glow diameter = worldRadius * this

export const K_MIN = 0.12;
export const K_MAX = 28;

// Legibility ramp, in *screen* pixels of a node's band radius (worldR * k).
export const LABEL_R = 58; // band radius (px) at which a label switches on

export const FLY_MS = 520; // camera fly-to duration

// ── Small maths ──────────────────────────────────────────────────────────────
export const clamp = (v: number, lo: number, hi: number) =>
  v < lo ? lo : v > hi ? hi : v;

/** World radius of a tag at `depth` (0 = root). Halves each level by `DECAY`. */
export const worldRadius = (depth: number) => BASE_R * Math.pow(DECAY, depth);

// ── Camera ───────────────────────────────────────────────────────────────────
// screen = world * k + (x, y); transform-origin is the viewport's top-left.
export interface Cam {
  k: number;
  x: number;
  y: number;
}

export const projectX = (wx: number, cam: Cam) => wx * cam.k + cam.x;
export const projectY = (wy: number, cam: Cam) => wy * cam.k + cam.y;

/** Zoom by `factor` while pinning the world point under screen pixel (sx, sy). */
export const zoomAround = (
  cam: Cam,
  sx: number,
  sy: number,
  factor: number,
  kMin = K_MIN,
  kMax = K_MAX,
): Cam => {
  const k = clamp(cam.k * factor, kMin, kMax);
  const f = k / cam.k;
  return { k, x: sx - (sx - cam.x) * f, y: sy - (sy - cam.y) * f };
};

/** Camera that places world point (wx, wy) at the centre of a viewport at zoom k. */
export const camCenteredOn = (
  wx: number,
  wy: number,
  k: number,
  viewW: number,
  viewH: number,
): Cam => ({ k, x: viewW / 2 - wx * k, y: viewH / 2 - wy * k });

/** Hold a camera inside the view the map opens on: `home` is the floor, not just the
 *  starting point. Zoom cannot go below `home.k`, and the viewport cannot leave the
 *  world rect `home` frames — so pushing in and moving around is the whole freedom,
 *  and there is no way to end up looking at the empty space around the map.
 *
 *  The bounds are always satisfiable: at k = home.k they pin the camera to `home`
 *  exactly, and every step further in only widens the slack. */
export const clampCam = (
  cam: Cam,
  home: Cam,
  viewW: number,
  viewH: number,
): Cam => {
  if (!(home.k > 0)) return cam;
  const k = clamp(cam.k, home.k, K_MAX);
  // The world rect `home` has on screen, in world units.
  const wx0 = -home.x / home.k;
  const wy0 = -home.y / home.k;
  const wx1 = (viewW - home.x) / home.k;
  const wy1 = (viewH - home.y) / home.k;
  // Its left edge must sit at or left of the viewport's, its right edge at or right.
  return {
    k,
    x: clamp(cam.x, viewW - wx1 * k, -wx0 * k),
    y: clamp(cam.y, viewH - wy1 * k, -wy0 * k),
  };
};

export const lerpCam = (a: Cam, b: Cam, t: number): Cam => ({
  k: a.k + (b.k - a.k) * t,
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

/** Zoom that makes a tag's *children* (depth+1) legible — used by fly-to. */
export const zoomForChildrenOf = (depth: number) =>
  clamp(LABEL_R / worldRadius(depth + 1), K_MIN, K_MAX);

/** Radius of the ring the roots sit on (grows with root count). */
export const ringRadius = (n: number) =>
  n <= 1 ? 0 : BASE_R * (1.7 + n * 0.34);

// ── Balloon-tree layout (children orbit their parent; non-overlapping, analytic) ─
// A radial tidy-tree puts a parent at the INNER edge of a wide wedge, so children at
// the wedge's angular extremes end up far from the parent (long diagonal edges). A
// BALLOON tree fixes that: each node sits at the CENTRE and its children orbit around
// it, so every child hugs the parent.
//
// Each subtree is summarised by an OFFSET bounding circle in the node's local frame
// (outward = +x): centre (c, 0), radius rho. Because a subtree fans outward, the circle
// is pushed forward (c > 0) and stays tight — a deep, thin chain has a small rho, so its
// parent can place it CLOSE instead of clearing a giant node-centred circle (which is
// what made deep subtrees fling far). A child placed at distance D subtends ±asin(rho /
// (D + c)) at the node; packing children into DISJOINT such intervals guarantees their
// subtrees never overlap (a ray through the node separates any two), and they fan into
// the sector away from the parent edge so nothing curls back to cross it. Recursively,
// whole subtrees stay disjoint ⇒ no overlaps, no crossings, no strays.

export interface TagLayoutInput {
  /** Root tag ids (incl. the synthetic UNTAGGED root) in display order. */
  roots: string[];
  /** parent tag id → child tag ids. */
  childrenOf: Map<string, string[]>;
  /** Disc radius (world) of a tag — the layout packs by this so discs never overlap. */
  radiusOf: (id: string) => number;
}

/**
 * Live-tunable layout + sizing knobs. All defaults below reproduce the shipped
 * layout. Pure data — buildTagLayout and containerRadius read these instead of
 * module constants.
 */
export interface LayoutParams {
  // ── Spacing (buildTagLayout) ──
  /** Sibling breathing room as a FRACTION of subtree size (the gravity knob).
   *  Lower = subtrees hug; higher = more air between them. Drives angular packing. */
  breathe: number;
  /** Fraction of the full circle a NON-ROOT's children may fan into (0–1). The rest
   *  is left as a gap toward the parent so subtrees don't curl over the incoming edge. */
  childArcFrac: number;
  /** Fraction of the full circle a ROOT's children may fan into (0–1). Roots have no
   *  incoming edge, so they fan WIDE — a small value here crams a root's children into
   *  a wedge and flings them far out. Kept separate from childArcFrac for that reason. */
  rootArcFrac: number;
  /** Link length is EDGE-to-edge (circle edge → circle edge — the visible line),
   *  base `gapFloor` world units plus an optional size-proportional term `(a+b)·this`. */
  gapFactor: number;
  /** Base edge-to-edge link length, world units — the visible line length when a
   *  level isn't crowded (crowded levels stretch further to stay non-overlapping). */
  gapFloor: number;
  /** Global multiplier on link length. Scales the EDGE gap only (not the circle
   *  radii), so it maps directly to visible line length at any circle size. */
  distanceMult: number;
  /** Per-depth decay of link length: a child at depth d gets a link of this^d × the
   *  base. 1 = flat (every level the same world length — dwarfs small deep circles);
   *  0.5 = links halve each level in step with the circles. */
  linkDepthDecay: number;
  // ── Sizing (containerRadius) ──
  /** Empty / minimum disc radius = worldRadius(depth) * containerFloor. */
  containerFloor: number;
  /** Breathing multiplier on a LEAF group's member-area need (1 = exactly the
   *  area dots need to float; >1 = extra space). */
  containerLeafCap: number;
  /** Disc cap for a group WITH children, as a multiple of worldRadius(depth)
   *  (kept tight so a parent never swallows its child circles). */
  containerParentCap: number;
  /** Member-dot spacing inside a disc, as a multiple of PERSON_R. */
  memberSpacing: number;
}

export const DEFAULT_LAYOUT_PARAMS: LayoutParams = {
  breathe: 0.33,
  childArcFrac: 1, // full circle (stagger rings now absorb crowding, not a narrow fan)
  rootArcFrac: 1, // roots fan the full circle
  gapFactor: 0, // pure edge-based length — link length doesn't grow with circle size
  gapFloor: 114, // base visible link length (world units)
  distanceMult: 3,
  linkDepthDecay: 0.52, // links shrink with depth in step with the circles
  containerFloor: 1.15,
  containerLeafCap: 1.0,
  containerParentCap: 2.0,
  memberSpacing: 2.4,
};

export const buildTagLayout = (
  input: TagLayoutInput,
  params: LayoutParams = DEFAULT_LAYOUT_PARAMS,
): Map<string, { x: number; y: number }> => {
  const { roots, childrenOf, radiusOf } = input;
  const { breathe, gapFactor, gapFloor, distanceMult } = params;
  /** Edge-to-edge link length (world units): base gapFloor, plus an optional
   *  size-proportional term. This is the visible line length (edges render trimmed
   *  to each circle), so it's measured edge→edge, not centre→centre. */
  const layoutGap = (a: number, b: number) =>
    Math.max(gapFloor, (a + b) * gapFactor);
  /** Radians children fan into around a non-root node (roots use the full circle). */
  const CHILD_ARC = 2 * Math.PI * params.childArcFrac;
  const rOf = (id: string) => Math.max(radiusOf(id), 1);
  const pos = new Map<string, { x: number; y: number }>();
  if (!roots.length) return pos;

  // Tags reachable from a root (cycle-safe); kids() filters to that set.
  const idSet = new Set<string>();
  const walk = (id: string) => {
    if (idSet.has(id)) return;
    idSet.add(id);
    for (const k of childrenOf.get(id) ?? []) walk(k);
  };
  for (const r of roots) walk(r);
  if (!idSet.size) return pos;
  const kids = (id: string) =>
    (childrenOf.get(id) ?? []).filter((k) => idSet.has(k));

  // Each subtree is summarised by an OFFSET bounding circle in the node's local frame
  // (outward = +x): centre at (c, 0), radius rho. Because children fan OUTWARD, the
  // circle is pushed forward (c > 0) and stays tight — a deep, thin chain has a small
  // rho and a large c, so its parent can place it CLOSE (it doesn't need to clear a
  // giant node-centred circle). That's what stops deep subtrees from being flung far.
  // A child placed at distance D along angle φ has its bounding circle centred at
  // (D + c) from the node, so it subtends ±asin(rho / (D + c)) there; packing children
  // into disjoint such intervals guarantees their subtrees never overlap.
  interface Box {
    c: number;
    rho: number;
    kids: { id: string; D: number; phi: number }[];
  }
  const box = new Map<string, Box>();

  // Smallest circle centred on the x-axis enclosing a set of circles (convex in cx →
  // ternary search). Used to roll a node's disc + its children's boxes into one box.
  const enclose = (
    els: { x: number; y: number; r: number }[],
  ): { c: number; rho: number } => {
    let lo = Math.min(...els.map((e) => e.x - e.r));
    let hi = Math.max(...els.map((e) => e.x + e.r));
    const Rof = (cx: number) =>
      Math.max(...els.map((e) => Math.hypot(cx - e.x, e.y) + e.r));
    for (let i = 0; i < 60; i++) {
      const m1 = lo + (hi - lo) / 3,
        m2 = hi - (hi - lo) / 3;
      if (Rof(m1) < Rof(m2)) hi = m2;
      else lo = m1;
    }
    const c = (lo + hi) / 2;
    return { c, rho: Rof(c) };
  };

  // Pack `children` (each a box) around a node of radius `own`, fanning into `budget`
  // radians centred on the outward axis (φ = 0). Returns each child's distance D + angle φ
  // and the node's own rolled-up box.
  //
  // DISJOINT CONES + variable link length: every child gets its OWN angular wedge inside
  // the budget — no angle is ever reused. A child placed at link distance D subtends a cone
  // of half-angle asin(rho/(D+c)) from the parent, so pushing a child OUT shrinks its cone.
  // When the children's cones overflow the budget at their hug distance, the WIDEST subtrees
  // are pushed outward (their cones shrink) until the whole fan fits; small ones keep hugging.
  //
  // Why this is crossing-free (the old ring packer was NOT): disjoint angular cones guarantee
  // (a) the discs never overlap (a box lives inside its cone; disjoint cones ⇒ disjoint boxes),
  // AND (b) no parent→child EDGE ever crosses another child — each edge rides its child's centre
  // angle, which lies strictly inside that child's own cone and therefore outside every sibling's.
  const pack = (
    own: number,
    children: Box[],
    childDiscR: number[],
    budget: number,
    gapScale = 1,
  ) => {
    // Hug distance (edge-to-edge): centre-to-centre = the two radii + the edge gap.
    // distanceMult scales the GAP only; gapScale is the per-depth link decay.
    const Dbase = children.map(
      (_, i) =>
        own +
        childDiscR[i] +
        layoutGap(own, childDiscR[i]) * distanceMult * gapScale,
    );
    // Cone half-angle of child i placed at LINK distance D (centre-distance D + c).
    // Breathing room is a fraction of the subtree (rho·breathe), a free safety margin
    // over the true footprint asin(rho/(D+c)).
    const halfD = (D: number, i: number) =>
      Math.asin(
        clamp(
          (children[i].rho * (1 + breathe)) / Math.max(D + children[i].c, 1e-6),
          0,
          1,
        ),
      );
    // Smallest D ≥ Dbase whose cone half-angle ≤ cap. Half-angle decreases monotonically with
    // D and → 0 as D → ∞, so any positive cap is reachable (guarantees the fit search below).
    const distForHalf = (i: number, cap: number) => {
      if (halfD(Dbase[i], i) <= cap) return Dbase[i];
      let hi = Dbase[i];
      while (halfD(hi, i) > cap && hi < 1e12) hi *= 1.5;
      let lo = Dbase[i];
      for (let k = 0; k < 50; k++) {
        const m = (lo + hi) / 2;
        if (halfD(m, i) <= cap) hi = m;
        else lo = m;
      }
      return hi;
    };

    const n = children.length;
    const Dout = new Array<number>(n);
    const phiOut = new Array<number>(n);
    if (n) {
      // Cap every child's cone half-angle at H. total(H) = Σ 2·min(naturalHalf_i, H) is monotone
      // in H, so binary-search the largest H whose fan fits the budget. Children whose natural
      // cone already fits under H stay at their hug distance; wider ones are pushed out to reach H.
      const natHalf = children.map((_, i) => halfD(Dbase[i], i));
      const totalAt = (H: number) =>
        natHalf.reduce((s, h) => s + 2 * Math.min(h, H), 0);
      let H = Math.max(...natHalf);
      if (totalAt(H) > budget) {
        let lo = 0,
          hi = H;
        for (let k = 0; k < 60; k++) {
          const m = (lo + hi) / 2;
          if (totalAt(m) <= budget) lo = m;
          else hi = m;
        }
        H = lo;
      }
      for (let i = 0; i < n; i++)
        Dout[i] = natHalf[i] <= H ? Dbase[i] : distForHalf(i, H);
      // Lay the (now-disjoint) cones edge-to-edge, centred on the outward axis. Widest cones
      // sit at the centre, alternating outward, so the fan stays balanced; ties by index for
      // determinism. Arrangement is purely cosmetic — disjointness holds for any ordering.
      const wOf = (i: number) => 2 * halfD(Dout[i], i);
      const byWidth = [...Array(n).keys()].sort(
        (a, b) => wOf(b) - wOf(a) || a - b,
      );
      const seq: number[] = [];
      byWidth.forEach((i, k) => (k % 2 ? seq.push(i) : seq.unshift(i)));
      let cursor = -seq.reduce((a, i) => a + wOf(i), 0) / 2;
      for (const i of seq) {
        phiOut[i] = cursor + wOf(i) / 2;
        cursor += wOf(i);
      }
    }

    // Emit in ORIGINAL input order (ids filled by caller); roll all circles into the box.
    const els = [{ x: 0, y: 0, r: own }];
    const kidsOut: { id: string; D: number; phi: number }[] = [];
    children.forEach((cb, i) => {
      const rc = Dout[i] + cb.c;
      els.push({
        x: Math.cos(phiOut[i]) * rc,
        y: Math.sin(phiOut[i]) * rc,
        r: cb.rho,
      });
      kidsOut.push({ id: "", D: Dout[i], phi: phiOut[i] });
    });
    return { kidsOut, box: enclose(els) };
  };

  // Link length decays with depth so a deep child's link is in proportion to its
  // (shrunken) circle — a flat length would dwarf small deep circles ("too far apart").
  const gapScaleFor = (childDepth: number) =>
    Math.pow(params.linkDepthDecay, childDepth);

  // Bottom-up: build each node's box (disc + children's boxes rolled together).
  const build = (
    id: string,
    budget: number,
    onPath: Set<string>,
    depth: number,
  ) => {
    if (box.has(id) || onPath.has(id)) return;
    onPath.add(id);
    const ks = kids(id);
    const own = rOf(id);
    for (const k of ks) build(k, CHILD_ARC * 0.98, onPath, depth + 1);
    onPath.delete(id);
    if (!ks.length) {
      box.set(id, { c: 0, rho: own, kids: [] });
      return;
    }
    const { kidsOut, box: b } = pack(
      own,
      ks.map((k) => box.get(k)!),
      ks.map(rOf),
      budget,
      gapScaleFor(depth + 1),
    );
    kidsOut.forEach((ko, i) => (ko.id = ks[i]));
    box.set(id, { c: b.c, rho: b.rho, kids: kidsOut });
  };

  // Top-down: place a node, then its children at their (D, φ) relative to the outward ray.
  const place = (
    id: string,
    x: number,
    y: number,
    outward: number,
    onPath: Set<string>,
  ) => {
    if (onPath.has(id) || !box.has(id)) return;
    onPath.add(id);
    pos.set(id, { x, y });
    for (const ch of box.get(id)!.kids) {
      const a = outward + ch.phi;
      place(ch.id, x + Math.cos(a) * ch.D, y + Math.sin(a) * ch.D, a, onPath);
    }
    onPath.delete(id);
  };

  if (roots.length <= 1) {
    build(roots[0], 2 * Math.PI * 0.98, new Set(), 0); // lone root: children use the full circle
    place(roots[0], 0, 0, -Math.PI / 2, new Set());
  } else {
    // Roots have no incoming edge, so their children fan into the wide ROOT_ARC (not
    // the narrower non-root CHILD_ARC) — otherwise a root's children cram and fling out.
    const ROOT_ARC = 2 * Math.PI * params.rootArcFrac;
    for (const r of roots) build(r, ROOT_ARC * 0.98, new Set(), 0);
    // Roots have no parent edge, so (unlike interior nodes) crossing-free is moot — only
    // non-overlap matters. Arrange them on ONE ring around the origin so no root is flung
    // far from the rest: each root fans OUTWARD, subtending 2·asin(rho/(R+c)) at the centre.
    // Grow the ring radius R until every root's angular slice fits the full circle, then
    // spread them evenly. A huge root simply claims a wider arc instead of being pushed out.
    const boxes = roots.map((r) => box.get(r)!);
    const FULL = 2 * Math.PI * 0.95;
    const sliceAt = (R: number, b: Box) =>
      2 *
      Math.asin(clamp((b.rho * (1 + breathe)) / Math.max(R + b.c, 1e-6), 0, 1));
    const widthAt = (R: number) => boxes.reduce((s, b) => s + sliceAt(R, b), 0);
    // widthAt decreases monotonically in R → binary-search the smallest R that fits. Seed
    // lo so the ring clears the largest root's own footprint (R + c ≥ rho ⇒ slice ≤ π).
    let lo = Math.max(1, ...boxes.map((b) => b.rho - b.c));
    let hi = lo;
    while (widthAt(hi) > FULL && hi < 1e12) hi *= 1.5;
    for (let k = 0; k < 60; k++) {
      const m = (lo + hi) / 2;
      if (widthAt(m) <= FULL) hi = m;
      else lo = m;
    }
    const R = hi;
    // Lay each root's slice edge-to-edge, sharing the leftover arc as even gaps between them.
    const widths = boxes.map((b) => sliceAt(R, b));
    const gap =
      (2 * Math.PI - widths.reduce((a, w) => a + w, 0)) / roots.length;
    let cursor = 0;
    roots.forEach((id, i) => {
      const a = cursor + widths[i] / 2;
      place(id, Math.cos(a) * R, Math.sin(a) * R, a, new Set());
      cursor += widths[i] + gap;
    });
  }
  return pos;
};

/** Initial camera: fit the root ring into the viewport, but never so far out that
 * the roots themselves stop being legible — past that point the user pans. */
export const initialCam = (
  rootCount: number,
  viewW: number,
  viewH: number,
): Cam => {
  const bbox = ringRadius(rootCount) + BASE_R * GLOW_SCALE * 0.6;
  const fit = (Math.min(viewW, viewH) * 0.46) / Math.max(bbox, 1);
  const k = clamp(fit, 0.5, 1.25); // floor keeps depth-0 roots above the LOD threshold
  return camCenteredOn(0, 0, k, viewW, viewH);
};

/** Golden angle (Vogel spiral) — the irrational turn that gives phyllotaxis its even fill. */
export const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5)); // ≈ 2.39996 rad (137.5°)

/**
 * Deterministic sunflower (phyllotaxis) packing: the local offset of the i-th of
 * `count` points spread evenly inside a disc of radius `R`. Ordered so index 0 sits at
 * the centre and higher indices spiral outward — callers pass members sorted by
 * closeness so the most-recent contacts land in the middle. `sqrt` on the radius gives
 * equal-area (even-density) spacing instead of a centre clump.
 */
export const phyllotaxisOffset = (i: number, count: number, R: number) => {
  if (count <= 1) return { dx: 0, dy: 0 }; // a lone member sits dead-centre
  const rr = R * Math.sqrt((i + 0.5) / count);
  const a = i * GOLDEN_ANGLE;
  return { dx: Math.cos(a) * rr, dy: Math.sin(a) * rr };
};

/**
 * World radius of a group's bounding circle — the disc its member dots float
 * FREELY inside. Sized to the area its members actually need (grows ~sqrt(N)), so
 * dots scatter through the interior instead of being crammed onto the wall as a
 * ring. A floor keeps empty/sparse groups a visible disc.
 *
 * The split matters: a LEAF group is never capped below its members' area need —
 * crushing it is exactly what forced dots into a ring. A group WITH children is
 * capped tight (containerParentCap·worldRadius) so its disc can't swallow the
 * child circles orbiting just outside; those groups usually hold few direct
 * members anyway.
 */
export const containerRadius = (
  depth: number,
  memberCount: number,
  hasChildren: boolean,
  params: LayoutParams = DEFAULT_LAYOUT_PARAMS,
): number => {
  const spacing = PERSON_R * params.memberSpacing;
  const floor = worldRadius(depth) * params.containerFloor;
  // N dots each owning a spacing² cell need a disc of area N·spacing², i.e. radius
  // sqrt(N/π)·spacing; +PERSON_R so edge dots' bodies fit inside. This is the room
  // members need to float without packing — never go below it for a leaf.
  const areaFit =
    memberCount > 0 ? Math.sqrt(memberCount / Math.PI) * spacing + PERSON_R : 0;

  if (!hasChildren) {
    // Leaf: members float freely. Disc tracks their area need (×leafCap as a
    // breathing multiplier), with the floor as the minimum. NOT capped — so a
    // crowded leaf grows instead of crushing its dots onto the wall.
    return Math.max(
      floor,
      areaFit * params.containerLeafCap,
      PERSON_R + spacing,
    );
  }
  // Has children: cap tight so the disc can't swallow its child circles. Never
  // below room for one dot (matters at deep levels where worldRadius < PERSON_R).
  const cap = Math.max(
    worldRadius(depth) * params.containerParentCap,
    PERSON_R + spacing,
  );
  return clamp(Math.max(floor, areaFit), Math.min(floor, cap), cap);
};
