<script lang="ts" module>
  // Lifted from the relationship map (components/ConstellationMap.tsx) and ported
  // from React to Svelte 5. A zoomable star map of people and the constellations
  // (groups) they belong to: every group is a disc, its members are dots floating
  // inside it, subgroups orbit just outside, and relationships thread between people
  // across the whole map.
  //
  // The interesting part is that NOTHING here is a physics simulation. Group discs
  // are placed by an analytic balloon-tree packer (./constellationForce.ts) that gives
  // every subtree its own angular cone, which is what makes the layout non-overlapping
  // AND crossing-free by construction; member dots inside a disc take deterministic
  // phyllotaxis slots ordered by how recently you spoke, so the people you actually see
  // sit at the centre. Person-to-person edges are the only lines that can cut through
  // an unrelated group, so those get bowed around it (./edgeRouting.ts).
  //
  // What changed in the port, and why:
  //   - The original also runs a small d3-force simulation, purely to settle people
  //     who hang off another person rather than off a group. The demo graph has none,
  //     so the simulation (and the d3-force dependency) is gone — see ./hierarchy.ts.
  //   - React hooks became runes: useMemo → module-level consts (the graph is static
  //     here) or $derived, useState → $state, useEffect → $effect, useRef → plain lets.
  //   - framer-motion's spring on the name-pill width became a CSS transition, and the
  //     reduce-motion escape hatch is a media query rather than useReducedMotion().
  //   - The wheel drives the camera rather than the page: over the map it zooms, with
  //     or without ⌘/ctrl (a trackpad pinch sends ctrl-wheel), and panning is the drag.
  //     Vertical touch scrolling is still left to the browser — one finger scrolls, two pinch, since
  //     on a phone there is no pointer to move off the map. The +/− buttons went with
  //     it; the chrome left is the control that pulls back to the whole map, plus a
  //     names toggle. It opens with names on — turning them off collapses the pills to
  //     dots and shifts the type weight onto the group labels, so the map reads as
  //     constellations rather than as people.
  //   - Like the app, the exhibit opens framed on the whole map, so the first thing you
  //     see is the shape of the graph rather than one corner of it.
  //   - Editing is out of scope for an exhibit, so the parts that write — quick-add,
  //     drag-to-reparent, the search field, the full node editor — did not come along.
  //     Clicking a person opens the read-only detail card the original falls back to.
  //   - CSS custom properties (--ink-800, --cream-50…) were inlined as their literal
  //     values, since a snippet can't reach the source app's stylesheet.

  import {
    buildTagLayout,
    containerRadius,
    phyllotaxisOffset,
    initialCam,
    camCenteredOn,
    lerpCam,
    zoomAround,
    zoomForChildrenOf,
    clampCam,
    projectX,
    projectY,
    worldRadius,
    clamp,
    DEFAULT_LAYOUT_PARAMS,
    PERSON_R,
    GLOW_SCALE,
    K_MIN,
    K_MAX,
    FLY_MS,
    type Cam,
  } from "./constellationForce";
  import { bowPath, type Disc } from "./edgeRouting";
  import {
    buildHier,
    ancestorsOf,
    recencyOf,
    hexA,
    UNTAGGED,
    NEUTRAL,
    type Hue,
    type MPerson,
    type GraphPayload,
  } from "./hierarchy";

  // Warm neutrals from the source app's palette (globals.css), inlined.
  const CREAM_50 = "#fcfaf5";
  const INK_700 = "#4a4137";
  const INK_800 = "#342e27";

  // Node glyphs render in screen space at a constant size, so zooming never balloons
  // them (the world transform only repositions them). Group discs, edges and glows
  // stay in the world layer and scale with zoom.
  const PERSON_PX = 8;

  const FONT_STACK = 'system-ui, -apple-system, "Segoe UI", sans-serif';

  // Pixel width of a name as it will actually render, measured on an offscreen canvas
  // so the declutter boxes match the real pills. Cached per (weight, size, text); sizes
  // are bucketed to 0.5px by the caller, so the cache stays small.
  const labelWidthCache = new Map<string, number>();
  let labelCtx: CanvasRenderingContext2D | null | undefined;
  function measureLabel(text: string, fs: number, weight: number) {
    const key = `${weight}|${fs}|${text}`;
    const hit = labelWidthCache.get(key);
    if (hit != null) return hit;
    if (labelCtx === undefined) {
      labelCtx =
        typeof document !== "undefined"
          ? document.createElement("canvas").getContext("2d")
          : null;
    }
    let w: number;
    if (labelCtx) {
      labelCtx.font = `${weight} ${fs}px ${FONT_STACK}`;
      w = labelCtx.measureText(text).width;
    } else {
      w = text.length * fs * 0.6; // SSR / no-canvas fallback
    }
    labelWidthCache.set(key, w);
    return w;
  }

  interface TagGlyph {
    id: string;
    label: string;
    depth: number;
    rootId: string;
    hue: Hue;
    x: number;
    y: number;
    /** Radius of the disc members float inside. */
    R: number;
    people: number;
    groups: number;
  }

  interface PersonGlyph {
    id: string;
    depth: number;
    rootId: string;
    hue: Hue;
    x: number;
    y: number;
    /** Slot index inside the home disc — 0 is the most recent contact, at the centre. */
    slot: number;
    person: MPerson;
  }

  /**
   * Everything the view needs, derived once from the payload: the hierarchy, each
   * group's disc radius, the analytic tag layout, and every person pinned to a
   * phyllotaxis slot inside their home disc.
   */
  function buildScene(payload: GraphPayload) {
    const hier = buildHier(payload);
    const params = DEFAULT_LAYOUT_PARAMS;
    const allTagIds = [
      ...hier.tagById.keys(),
      ...(hier.hasUntagged ? [UNTAGGED] : []),
    ];
    const depthOf = (id: string) =>
      id === UNTAGGED ? 0 : (hier.depthOf.get(id) ?? 0);
    const hueOf = (rootId: string): Hue => hier.rootHue.get(rootId) ?? NEUTRAL;
    const labelOf = (id: string) =>
      id === UNTAGGED ? "Untagged" : (hier.tagById.get(id)?.label ?? "—");

    // Disc radius per group, computed BEFORE the layout so the layout can space groups
    // by their real size and never overlap them.
    const containerR = new Map<string, number>();
    for (const id of allTagIds) {
      containerR.set(
        id,
        containerRadius(
          depthOf(id),
          hier.directMembers.get(id)?.length ?? 0,
          (hier.childrenOf.get(id)?.length ?? 0) > 0,
          params,
        ),
      );
    }

    const tagPos = buildTagLayout(
      {
        roots: hier.roots,
        childrenOf: hier.childrenOf,
        radiusOf: (id) => containerR.get(id) ?? 0,
      },
      params,
    );

    const tags: TagGlyph[] = allTagIds.map((id) => {
      const p = tagPos.get(id) ?? { x: 0, y: 0 };
      return {
        id,
        label: labelOf(id),
        depth: depthOf(id),
        rootId: id === UNTAGGED ? UNTAGGED : (hier.rootOf.get(id) ?? id),
        hue: hueOf(id === UNTAGGED ? UNTAGGED : (hier.rootOf.get(id) ?? id)),
        x: p.x,
        y: p.y,
        R: containerR.get(id) ?? 0,
        people: hier.rolledUpCount.get(id) ?? 0,
        groups: hier.descendantCount.get(id) ?? 0,
      };
    });

    // Members take deterministic sunflower slots inside their home disc, ordered by
    // closeness (most recent contact first) so the people you actually see sit at the
    // centre. The disc radius is trimmed by PERSON_R so the outermost dot's body stays
    // inside the ring.
    const people: PersonGlyph[] = [];
    for (const [tagId, members] of hier.directMembers) {
      const centre = tagPos.get(tagId) ?? { x: 0, y: 0 };
      const R = Math.max((containerR.get(tagId) ?? PERSON_R) - PERSON_R, 0);
      const ordered = [...members].sort(
        (a, b) => recencyOf(b) - recencyOf(a) || (a.id < b.id ? -1 : 1),
      );
      ordered.forEach((p, i) => {
        const { dx, dy } = phyllotaxisOffset(i, ordered.length, R);
        people.push({
          id: p.id,
          depth: depthOf(tagId) + 1,
          rootId: p.rootId,
          hue: hueOf(p.rootId),
          x: centre.x + dx,
          y: centre.y + dy,
          slot: i,
          person: p,
        });
      });
    }

    // Group discs as circular obstacles for edge routing. The untagged bucket is not a
    // real group, so edges are allowed to cross it.
    const obstacles: Disc[] = tags
      .filter((t) => t.id !== UNTAGGED && t.R > 0)
      .map((t) => ({ id: t.id, x: t.x, y: t.y, r: t.R }));

    // Discs to exclude as obstacles for an edge endpoint: the disc it lives inside and
    // every ancestor disc. Omitting these is what stops an edge bowing against its own
    // container (and keeps same-disc relations straight).
    const excludeFor = new Map<string, Set<string>>();
    for (const p of hier.people) {
      const home = p.homeTagId ?? UNTAGGED;
      excludeFor.set(
        p.id,
        new Set([...ancestorsOf(home, hier.parentOf), home]),
      );
    }

    // Nesting edges, drawn circle-edge to circle-edge rather than centre to centre.
    const hierEdges = [...hier.parentOf].map(([child, parent]) => {
      const s = tagPos.get(parent) ?? { x: 0, y: 0 };
      const t = tagPos.get(child) ?? { x: 0, y: 0 };
      const dist = Math.hypot(t.x - s.x, t.y - s.y) || 1;
      const ux = (t.x - s.x) / dist;
      const uy = (t.y - s.y) / dist;
      const room = Math.max(dist - 2, 0);
      const sTrim = Math.min(containerR.get(parent) ?? 0, room);
      const tTrim = Math.min(
        containerR.get(child) ?? 0,
        Math.max(room - sTrim, 0),
      );
      return {
        id: `h:${parent}->${child}`,
        x1: s.x + ux * sTrim,
        y1: s.y + uy * sTrim,
        x2: t.x - ux * tTrim,
        y2: t.y - uy * tTrim,
        stroke: hueOf(hier.rootOf.get(child) ?? child).deep,
      };
    });

    const byId = new Map(people.map((p) => [p.id, p]));
    return {
      hier,
      tags,
      people,
      byId,
      obstacles,
      excludeFor,
      hierEdges,
      containerR,
      tagPos,
    };
  }
</script>

<script lang="ts">
  import { onMount } from "svelte";
  import UserIcon from "phosphor-svelte/lib/UserIcon";
  import CirclesThreeIcon from "phosphor-svelte/lib/CirclesThreeIcon";
  import FrameCornersIcon from "phosphor-svelte/lib/FrameCornersIcon";
  import TextAaIcon from "phosphor-svelte/lib/TextAaIcon";
  import XIcon from "phosphor-svelte/lib/XIcon";

  interface Props {
    payload: GraphPayload;
  }

  const { payload }: Props = $props();

  const scene = buildScene(payload);
  const { hier, tags, people, byId, obstacles, excludeFor, hierEdges } = scene;

  let stage = $state<HTMLDivElement | null>(null);
  let dims = $state({ w: 900, h: 520 });
  // The whole-map frame is computed from the stage's pixel size, so until the stage has
  // been measured any frame is a guess. Glyphs stay unrendered until then rather than
  // being placed by the guess and corrected a moment later, which is a visible lurch.
  //
  // This is also what splits the component across the server/client boundary: the shell
  // — the stage's box, its height and its paper — needs no measurement, so it renders on
  // the server and holds the space, and only the contents wait for the client. On the
  // client, measurement happens in onMount, after the stage is in the document but before
  // the browser paints, so the glyphs never appear anywhere but their final position.
  let measured = $state(false);
  let cam = $state<Cam | null>(null);
  let hoverId = $state<string | null>(null);
  let selectedId = $state<string | null>(null);
  // Group last flown to: a second click on the same one zooms further in, so the
  // first click's flight isn't immediately overridden.
  let focusedTagId = $state<string | null>(null);
  let grabbing = $state(false);
  let reduce = $state(false);

  // Two readings of the same map. With names off, every pill sits collapsed as its dot
  // and the group names carry the type hierarchy, so you read the shape of the
  // constellations; turning names on expands the pills and you read people instead.
  // Opens on the people reading — the names are there from the start, and turning them
  // off pulls back to the constellation shape.
  // Hovering or selecting a dot still opens its pill: a pointer state, not a resting label.
  let showNames = $state(true);
  /** Multiplier on group-label type, transitioned in CSS so the swap reads as one move. */
  const tagTypeBoost = $derived(showNames ? 1 : 1.5);

  // Live pan gesture. A press that never moves is a tap: on a disc it activates the
  // group, on the background it clears the selection.
  let drag: {
    lastX: number;
    lastY: number;
    moved: boolean;
    tag: TagGlyph | null;
  } | null = null;

  // Until the camera is taken over, the view is the whole-map frame at whatever the
  // stage currently measures — which is also what keeps a resize framed rather than
  // leaving the opening view pinned to the size the map happened to load at.
  // The whole-map frame is both where the map opens and as far out as it goes: `home`
  // is the floor for zoom and the wall for panning. Every gesture below writes a camera
  // without worrying about limits and the clamp here is what enforces them, so there is
  // one place the rule lives — including after a resize, where `home` changes under a
  // camera the reader set at the old size.
  const home = $derived(
    camForAll() ?? initialCam(hier.roots.length, dims.w, dims.h),
  );
  const c = $derived(clampCam(cam ?? home, home, dims.w, dims.h));

  // ── Camera ──
  let flyRaf = 0;
  function animateCamTo(to: Cam) {
    cancelAnimationFrame(flyRaf);
    // Clamped up front rather than left to the display clamp: the bounds are linear in
    // the camera, so a flight between two in-bounds cameras is in bounds the whole way,
    // and the flight lands where it is going instead of spending its tail against a wall.
    const target = clampCam(to, home, dims.w, dims.h);
    if (reduce) {
      cam = target;
      return;
    }
    const start = { ...c };
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / FLY_MS);
      const e = t * t * (3 - 2 * t); // smoothstep ease
      cam = lerpCam(start, target, e);
      if (t < 1) flyRaf = requestAnimationFrame(step);
    };
    flyRaf = requestAnimationFrame(step);
  }

  /** Camera framing a world bounding box, filling `pad` of the viewport. */
  function camForBox(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    pad: number,
  ): Cam {
    const k = clamp(
      Math.min(
        (dims.w * pad) / Math.max(maxX - minX, 1),
        (dims.h * pad) / Math.max(maxY - minY, 1),
      ),
      K_MIN,
      K_MAX,
    );
    return camCenteredOn(
      (minX + maxX) / 2,
      (minY + maxY) / 2,
      k,
      dims.w,
      dims.h,
    );
  }

  /** Frame a group's neighbourhood: its own disc, its children's, and its parent's —
   *  so from one view you can navigate either up or down. */
  function camForTag(t: TagGlyph): Cam {
    let minX = t.x - t.R,
      maxX = t.x + t.R,
      minY = t.y - t.R,
      maxY = t.y + t.R;
    const fit = (id: string) => {
      const g = tags.find((n) => n.id === id);
      if (!g) return;
      minX = Math.min(minX, g.x - g.R);
      maxX = Math.max(maxX, g.x + g.R);
      minY = Math.min(minY, g.y - g.R);
      maxY = Math.max(maxY, g.y + g.R);
    };
    for (const child of hier.childrenOf.get(t.id) ?? []) fit(child);
    const parent = hier.parentOf.get(t.id);
    if (parent) fit(parent);
    return camForBox(minX, minY, maxX, maxY, 0.82); // leaves a margin so neighbours peek in
  }

  /** Frame every node — the bounding box over all glyphs. */
  function camForAll(): Cam | null {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    const grow = (x: number, y: number, r: number) => {
      minX = Math.min(minX, x - r);
      maxX = Math.max(maxX, x + r);
      minY = Math.min(minY, y - r);
      maxY = Math.max(maxY, y + r);
    };
    for (const t of tags) grow(t.x, t.y, t.R);
    for (const p of people) grow(p.x, p.y, PERSON_R);
    if (!Number.isFinite(minX)) return null;
    return camForBox(minX, minY, maxX, maxY, 0.9);
  }

  // The map opens on the whole-map frame, so the fit control has nothing to do until
  // you have moved off it. Compared with a tolerance rather than by equality: a flight
  // lands on its target through a lerp, and sub-pixel drift shouldn't leave the button
  // sitting there claiming there is somewhere to go back to.
  const atFit = $derived(
    Math.abs(c.k - home.k) <= home.k * 0.005 &&
      Math.abs(c.x - home.x) <= 1 &&
      Math.abs(c.y - home.y) <= 1,
  );

  function activateTag(t: TagGlyph) {
    selectedId = null;
    if (focusedTagId === t.id) {
      // Second click: push in one more level, centred on the group.
      animateCamTo(
        camCenteredOn(t.x, t.y, zoomForChildrenOf(t.depth), dims.w, dims.h),
      );
      return;
    }
    focusedTagId = t.id;
    animateCamTo(camForTag(t));
  }

  // ── Measurement + motion preference ──
  onMount(() => {
    const el = stage;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0)
      dims = { w: rect.width, h: rect.height };
    // Unconditional: a stage with no box yet (display:none ancestor, say) still has to
    // draw, on the fallback dims, rather than stay permanently blank.
    measured = true;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      if (width > 0 && height > 0) dims = { w: width, h: height };
    });
    ro.observe(el);

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    reduce = mq.matches;
    const onMq = (e: MediaQueryListEvent) => (reduce = e.matches);
    mq.addEventListener("change", onMq);

    return () => {
      ro.disconnect();
      mq.removeEventListener("change", onMq);
      cancelAnimationFrame(flyRaf);
    };
  });

  // ── Wheel zoom ──
  // The wheel zooms the camera, and panning is the drag below — the split a map
  // makes, rather than the one an infinite canvas makes. It is the same gesture with
  // or without ⌘/ctrl, which matters because a trackpad pinch arrives as ctrl-wheel:
  // pinching and swiping both zoom, so neither reads as the "wrong" way to do it.
  //
  // The wheel is taken as soon as the pointer is over the map, with no click to arm
  // it: the map is the thing you came to use, and the cost is that a wheel scroll
  // that happens to cross it zooms instead of scrolling the page until the pointer is
  // past. Touch is exempt — one finger still scrolls the page (see touch-action).
  const LINE_PX = 16; // a "line" of deltaMode 1, roughly one line of body text
  $effect(() => {
    const el = stage;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cancelAnimationFrame(flyRaf);
      // Firefox reports lines (deltaMode 1) and pages (2) rather than pixels.
      const unit = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? dims.h : 1;
      const dy = e.deltaY * unit;
      const rect = el.getBoundingClientRect();
      // Anchored at the pointer, so the point under the cursor stays put and the
      // wheel reads as pushing into that spot rather than rescaling the whole view.
      // `home.k` as the floor here rather than only in the clamp below: zoom and the
      // anchor are solved together, so a wheel that runs into the floor has to stop the
      // scale and the translation at the same moment or the point under the cursor slides.
      cam = zoomAround(
        c,
        e.clientX - rect.left,
        e.clientY - rect.top,
        Math.exp(-dy * 0.01),
        home.k,
        K_MAX,
      );
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  // ── Touch pinch ──
  // Two fingers zoom and pan together, anchored at the gesture midpoint; one finger is
  // left to the browser so the page still scrolls (see touch-action: pan-y).
  $effect(() => {
    const el = stage;
    if (!el) return;
    let pinch: { dist: number; midX: number; midY: number } | null = null;
    const spread = (t: TouchList) =>
      Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      cancelAnimationFrame(flyRaf);
      drag = null;
      const rect = el.getBoundingClientRect();
      pinch = {
        dist: spread(e.touches),
        midX: (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left,
        midY: (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top,
      };
    };
    const onMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const midX =
        (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top;
      const d = spread(e.touches);
      const factor = d / pinch.dist;
      const panX = midX - pinch.midX;
      const panY = midY - pinch.midY;
      pinch = { dist: d, midX, midY };
      const z = zoomAround(c, midX, midY, factor, home.k, K_MAX);
      cam = { k: z.k, x: z.x + panX, y: z.y + panY };
    };
    const onEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null;
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  });

  // ── Drag to pan ──
  function beginDrag(e: PointerEvent, tag: TagGlyph | null) {
    cancelAnimationFrame(flyRaf);
    drag = { lastX: e.clientX, lastY: e.clientY, moved: false, tag };
    grabbing = true;
  }

  $effect(() => {
    const onMove = (e: PointerEvent) => {
      if (!drag) return;
      const dx = e.clientX - drag.lastX;
      const dy = e.clientY - drag.lastY;
      if (Math.abs(dx) + Math.abs(dy) > 3) {
        drag.moved = true;
      }
      drag.lastX = e.clientX;
      drag.lastY = e.clientY;
      cam = { k: c.k, x: c.x + dx, y: c.y + dy };
    };
    const onUp = () => {
      const d = drag;
      drag = null;
      grabbing = false;
      if (!d || d.moved) return;
      if (d.tag) activateTag(d.tag);
      else {
        selectedId = null;
        focusedTagId = null;
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  });

  // ── Screen-space derivations (recomputed as the camera moves) ──

  /** Screen scale for a node by depth: glyphs and labels ramp down as their on-screen
   *  band (worldRadius × zoom) shrinks, and grow to full size as you push in. */
  const lodScale = (depth: number) =>
    Math.max(0.4, Math.min(1, (worldRadius(depth) * c.k) / 120));
  /** Same ramp, un-floored: the label gap collapses fully when zoomed out, so text hugs
   *  its (now tiny) node instead of floating off at the 0.4 floor distance. */
  const lodGap = (depth: number) =>
    Math.max(0.12, Math.min(1, (worldRadius(depth) * c.k) / 120));

  const edgeMargin = $derived(Math.max(PERSON_R, 6 / c.k));

  /** Person↔person threads, each bowed around any group disc between its endpoints.
   *  A straight dot-to-dot line would slice unrelated constellations. */
  const relationPaths = $derived.by(() =>
    hier.relationLinks
      .map((l) => {
        const s = byId.get(l.source);
        const t = byId.get(l.target);
        if (!s || !t) return null;
        const ex = excludeFor.get(l.source) ?? new Set<string>();
        const et = excludeFor.get(l.target) ?? new Set<string>();
        const obs = obstacles.filter((d) => !ex.has(d.id) && !et.has(d.id));
        const lit = selectedId === l.source || selectedId === l.target;
        return {
          id: l.id,
          d: bowPath({ x: s.x, y: s.y }, { x: t.x, y: t.y }, obs, edgeMargin),
          lit,
        };
      })
      .filter((p): p is { id: string; d: string; lit: boolean } => p !== null),
  );

  /**
   * Decide which dots morph open into a name-pill: collect every candidate, then keep
   * them greedily by priority and DROP any whose pill would overlap one already kept —
   * so a crowded map reads as crisp, non-overlapping pills instead of a jumble. The box
   * is centred on the dot (the pill expands in place). Selected and hovered dots are
   * tier-1 and reserve their space first; the rest compete by closeness, so the most
   * recent contacts keep their names when space is tight. With names off, only tier-1
   * is a candidate at all, so every other pill animates shut.
   */
  const labeled = $derived.by(() => {
    type Cand = {
      id: string;
      sx: number;
      sy: number;
      w: number;
      h: number;
      fs: number;
      pr: number;
    };
    const cand: Cand[] = [];
    for (const n of people) {
      const sel = selectedId === n.id;
      const hov = hoverId === n.id;
      if (!showNames && !sel && !hov) continue;
      const s = lodScale(n.depth);
      const fs = Math.round(Math.max(11, 11.5 * s) * 2) / 2; // min legible, bucketed to 0.5px
      const w = measureLabel(n.person.name, fs, sel ? 700 : 500) + 14; // + 7px pill padding each side
      const h = Math.max(2 * PERSON_PX * s, fs + 8);
      cand.push({
        id: n.id,
        sx: projectX(n.x, c),
        sy: projectY(n.y, c),
        w,
        h,
        fs,
        pr: sel ? 4 : hov ? 3 : 1 / (1 + n.slot),
      });
    }
    cand.sort((a, b) => b.pr - a.pr || (a.id < b.id ? -1 : 1));
    const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const GAP = 2;
    const out = new Map<string, { w: number; fs: number }>();
    for (const l of cand) {
      const x0 = l.sx - l.w / 2 - GAP,
        x1 = l.sx + l.w / 2 + GAP;
      const y0 = l.sy - l.h / 2 - GAP,
        y1 = l.sy + l.h / 2 + GAP;
      const tier1 = l.pr >= 3;
      const overlap = placed.some(
        (b) => x0 < b.x1 && x1 > b.x0 && y0 < b.y1 && y1 > b.y0,
      );
      if (tier1 || !overlap) {
        out.set(l.id, { w: l.w, fs: l.fs });
        placed.push({ x0, y0, x1, y1 });
      }
    }
    return out;
  });

  // ── Detail card ──
  const selected = $derived(
    selectedId ? (hier.peopleById.get(selectedId) ?? null) : null,
  );

  const detail = $derived.by(() => {
    if (!selected) return null;
    const hue = hier.rootHue.get(selected.rootId) ?? NEUTRAL;
    const chain = selected.homeTagId
      ? [...ancestorsOf(selected.homeTagId, hier.parentOf), selected.homeTagId]
      : [];
    const data = selected.node.data;
    const met = data.met ? new Date(data.met) : null;
    const lastSpoke = data.last_spoke?.length
      ? data.last_spoke
          .map((s) => new Date(s.date))
          .sort((a, b) => b.getTime() - a.getTime())[0]
      : null;
    const relations = hier.relationLinks
      .filter((l) => l.source === selected.id || l.target === selected.id)
      .map((l) => ({
        name:
          hier.peopleById.get(l.source === selected.id ? l.target : l.source)
            ?.name ?? "—",
        context: l.context,
      }));
    return {
      name: selected.name,
      initials:
        selected.name
          .split(/\s+/)
          .slice(0, 2)
          .map((w) => w[0] ?? "")
          .join("")
          .toUpperCase() || "·",
      hue,
      sub:
        met && !isNaN(met.getTime())
          ? `Met ${met.toLocaleDateString(undefined, { month: "short", year: "numeric" })}`
          : "",
      chips: chain.length
        ? chain.map((id, i) => ({
            name: hier.tagById.get(id)?.label ?? "—",
            outline: i > 0,
          }))
        : [{ name: "Untagged", outline: false }],
      note: data.notes?.trim() ?? "",
      last: lastSpoke
        ? `Last spoke ${lastSpoke.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`
        : "No interactions logged.",
      relations,
    };
  });

  const caption = $derived(`${hier.people.length} people`);
</script>

<div
  class="stage"
  class:grabbing
  bind:this={stage}
  onpointerdown={(e) => {
    if ((e.target as HTMLElement).closest("[data-ui],[data-node]")) return;
    beginDrag(e, null);
  }}
>
  <div class="backdrop" aria-hidden="true"></div>

  {#if measured}
    <!-- ===== World layer (pan/zoom transform) ===== -->
    <div
      class="world"
      style:transform="translate({c.x}px,{c.y}px) scale({c.k})"
    >
      <!-- nebula glows — a soft halo behind each group's disc, in its hue -->
      {#each tags as t (t.id)}
        {@const D = worldRadius(t.depth) * GLOW_SCALE * 2}
        <div
          class="nebula"
          aria-hidden="true"
          style:left="{t.x}px"
          style:top="{t.y}px"
          style:width="{D}px"
          style:height="{D}px"
          style:background="radial-gradient(circle, {hexA(t.hue.dot, 0.1)} 0%, {hexA(
            t.hue.dot,
            0,
          )} 68%)"
        ></div>
      {/each}

      <!-- group discs — the world-space circle that visually CONTAINS its member dots.
         The whole disc is the zoom-in target; member dots paint above it and capture
         their own clicks, so a tap on empty disc area activates the group. -->
      {#each tags as t (t.id)}
        {@const hov = hoverId === t.id}
        <div
          data-node
          class="disc"
          role="button"
          tabindex="0"
          aria-label="Zoom into {t.label}"
          title="Zoom into {t.label}"
          style:left="{t.x}px"
          style:top="{t.y}px"
          style:width="{t.R * 2}px"
          style:height="{t.R * 2}px"
          style:border="{(hov ? 2.5 : 1.5) / c.k}px solid {hexA(
            t.hue.dot,
            hov ? 0.8 : 0.55,
          )}"
          style:background={hexA(t.hue.soft, 0.18)}
          onpointerdown={(e) => beginDrag(e, t)}
          onpointerenter={() => (hoverId = t.id)}
          onpointerleave={() => (hoverId = null)}
          onkeydown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              activateTag(t);
            }
          }}
        ></div>
      {/each}

      <!-- edges — nesting lines run circle edge to circle edge; person↔person threads
         are dashed and bow around any group disc in the way -->
      <svg class="edges" aria-hidden="true">
        {#each hierEdges as e (e.id)}
          <line
            x1={e.x1}
            y1={e.y1}
            x2={e.x2}
            y2={e.y2}
            stroke={e.stroke}
            stroke-width="1.75"
            stroke-opacity="0.85"
            vector-effect="non-scaling-stroke"
          />
        {/each}
        {#each relationPaths as p (p.id)}
          <path
            d={p.d}
            fill="none"
            stroke={p.lit ? INK_800 : INK_700}
            stroke-width={p.lit ? 1.6 : 1}
            stroke-opacity={p.lit ? 0.9 : 0.5}
            stroke-dasharray="2 3"
            vector-effect="non-scaling-stroke"
          />
        {/each}
      </svg>
    </div>

    <!-- ===== Screen-space glyphs (constant size, projected from world) ===== -->

    <!-- person dots — each morphs into a name-pill (animated width) when it wins a label
       slot: the hue ring stretches into the pill outline and the name appears in place -->
    {#each people as n (n.id)}
      {@const sel = selectedId === n.id}
      {@const hov = hoverId === n.id}
      {@const lab = labeled.get(n.id)}
      {@const s = lodScale(n.depth)}
      {@const r = PERSON_PX * s * (sel || hov ? 1.4 : 1)}
      <button
        data-node
        type="button"
        class="dot"
        title={n.person.name}
        aria-label={n.person.name}
        style:left="{projectX(n.x, c)}px"
        style:top="{projectY(n.y, c)}px"
        style:width="{lab ? lab.w : r * 2}px"
        style:height="{lab ? Math.max(r * 2, lab.fs + 8) : r * 2}px"
        style:border="{sel ? 3 : 2}px solid {sel ? n.hue.deep : n.hue.dot}"
        style:background={lab ? CREAM_50 : sel ? n.hue.soft : "#ffffff"}
        style:box-shadow="0 1px 2px rgba(34,30,25,.16), 0 0 {r * 1.4}px {hexA(
          n.hue.dot,
          0.22,
        )}"
        style:z-index={sel ? 9 : hov ? 8 : lab ? 7 : 4}
        onclick={(e) => {
          e.stopPropagation();
          focusedTagId = null;
          selectedId = sel ? null : n.id;
        }}
        onpointerenter={() => (hoverId = n.id)}
        onpointerleave={() => (hoverId = null)}
      >
        <span
          class="dot-name"
          aria-hidden={!lab}
          style:opacity={lab ? 1 : 0}
          style:font-size="{lab?.fs ?? 11}px"
          style:font-weight={sel ? 700 : 500}
          style:color={sel ? n.hue.deep : INK_800}>{n.person.name}</span
        >
      </button>
    {/each}

    <!-- group labels — sit just below the disc so they clear the dots floating inside -->
    {#each tags as t (t.id)}
      {@const s = lodScale(t.depth)}
      <button
        data-node
        type="button"
        class="tag-label"
        style:left="{projectX(t.x, c)}px"
        style:top="{projectY(t.y, c) + t.R * c.k + 14 * lodGap(t.depth)}px"
        onclick={(e) => {
          e.stopPropagation();
          activateTag(t);
        }}
      >
        <span
          class="tag-name"
          style:font-size="{Math.max(
            13,
            Math.min(19, 13 + (3 - Math.min(t.depth, 3)) * 2),
          ) *
            s *
            tagTypeBoost}px"
          style:color={t.hue.deep}>{t.label}</span
        >
        <span
          class="stat-row"
          style:font-size="{11 * s}px"
          style:gap="{7 * s}px"
        >
          <span style:gap="{3 * s}px"
            >{t.people}<UserIcon size={12 * s} weight="fill" /></span
          >
          {#if t.groups > 0}
            <span style:gap="{3 * s}px"
              >{t.groups}<CirclesThreeIcon size={12 * s} weight="fill" /></span
            >
          {/if}
        </span>
      </button>
    {/each}
  {/if}

  <!-- ===== Chrome ===== -->
  <div class="caption" data-ui>{caption}</div>

  <!-- Both controls drive the camera, so they arrive with the glyphs rather than sitting
       inert on the server-rendered shell. -->
  {#if measured}
    <div class="controls" data-ui>
      <!-- The fit control fades rather than unmounts, so a click that lands the fit doesn't
         yank the button out from under the pointer mid-flight. `inert` keeps it off the
         tab order while it is faded out. The names toggle is always live. -->
      <button
        type="button"
        class:is-idle={atFit}
        inert={atFit}
        title="Fit the whole map"
        aria-label="Fit the whole map"
        onclick={() => {
          focusedTagId = null;
          animateCamTo(home);
        }}
      >
        <FrameCornersIcon size={15} />
      </button>
      <button
        type="button"
        class:is-on={showNames}
        aria-pressed={showNames}
        title={showNames ? "Hide names" : "Show names"}
        aria-label={showNames ? "Hide names" : "Show names"}
        onclick={() => (showNames = !showNames)}
      >
        {#if showNames}
          <TextAaIcon size={15} />
        {:else}
          <CirclesThreeIcon size={15} />
        {/if}
      </button>
    </div>
  {/if}

  <p class="hint" data-ui>scroll to zoom · drag to pan</p>

  {#if detail}
    <div class="card" data-ui>
      <button
        type="button"
        class="card-close"
        aria-label="Close"
        onclick={() => (selectedId = null)}
      >
        <XIcon size={14} weight="bold" />
      </button>
      <div class="card-head">
        <span
          class="avatar"
          style:background={hexA(detail.hue.dot, 0.16)}
          style:color={detail.hue.deep}
          style:border-color={hexA(detail.hue.dot, 0.5)}>{detail.initials}</span
        >
        <span>
          <span class="card-name">{detail.name}</span>
          {#if detail.sub}<span class="card-sub">{detail.sub}</span>{/if}
        </span>
      </div>
      <div class="chips">
        {#each detail.chips as chip (chip.name)}
          <span
            class="chip"
            style:background={chip.outline
              ? "transparent"
              : hexA(detail.hue.dot, 0.14)}
            style:border="1px solid {hexA(
              detail.hue.dot,
              chip.outline ? 0.45 : 0,
            )}"
            style:color={detail.hue.deep}>{chip.name}</span
          >
        {/each}
      </div>
      {#if detail.note}<p class="card-note">{detail.note}</p>{/if}
      <p class="card-meta">{detail.last}</p>
      {#if detail.relations.length}
        <ul class="relations">
          {#each detail.relations as rel (rel.name)}
            <li>
              <strong>{rel.name}</strong>{#if rel.context}
                — {rel.context}{/if}
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}
</div>

<style>
  /* The exhibit keeps the source app's warm paper palette rather than following the
     blog's theme: it is a window onto another product, not a piece of this site. */
  .stage {
    position: relative;
    width: 100%;
    /* Square rather than a viewport-height clamp: the layout is a radial one —
       rings of people around a place — and a square is the only box where a
       ring reaches the same distance from centre on every axis, so the outermost
       orbit is not clipped left and right while empty space sits above it. */
    aspect-ratio: 1;
    overflow: hidden;
    border-radius: 0.75rem;
    background: #fcfaf5;
    color: #4a4137;
    font-family:
      system-ui,
      -apple-system,
      "Segoe UI",
      sans-serif;
    -webkit-font-smoothing: antialiased;
    user-select: none;
    cursor: grab;
    /* One finger scrolls the page; two fingers pinch-zoom the map. */
    touch-action: pan-y;
  }

  .stage.grabbing {
    cursor: grabbing;
  }

  .backdrop {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background:
      radial-gradient(
        ellipse at 50% 42%,
        rgba(255, 255, 255, 0.5) 0%,
        rgba(0, 0, 0, 0) 60%
      ),
      radial-gradient(
        circle at 18% 22%,
        rgba(203, 184, 159, 0.16) 0px,
        rgba(0, 0, 0, 0) 1.4px
      ),
      radial-gradient(
        circle at 70% 64%,
        rgba(203, 184, 159, 0.14) 0px,
        rgba(0, 0, 0, 0) 1.3px
      );
    background-size:
      auto,
      46px 46px,
      64px 64px;
  }

  .world {
    position: absolute;
    left: 0;
    top: 0;
    width: 0;
    height: 0;
    transform-origin: 0 0;
  }

  .nebula {
    position: absolute;
    transform: translate(-50%, -50%);
    border-radius: 50%;
    pointer-events: none;
  }

  .disc {
    position: absolute;
    transform: translate(-50%, -50%);
    border-radius: 50%;
    cursor: pointer;
    /* Clip the hitbox to the visible circle so the square's corners stop capturing
       clicks meant for an overlapping neighbour disc. */
    clip-path: circle(50%);
    transition:
      border-color 0.15s,
      background 0.15s;
  }

  .edges {
    position: absolute;
    left: 0;
    top: 0;
    width: 0;
    height: 0;
    overflow: visible;
    pointer-events: none;
  }

  .dot {
    position: absolute;
    transform: translate(-50%, -50%);
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    padding: 0;
    border-radius: 999px;
    cursor: pointer;
    /* The ring is identical collapsed or expanded, so the circle simply stretches
       into the name plate. */
    transition:
      width 0.24s cubic-bezier(0.2, 0.9, 0.3, 1),
      height 0.24s cubic-bezier(0.2, 0.9, 0.3, 1),
      background-color 0.15s;
  }

  .dot-name {
    white-space: nowrap;
    padding: 0 7px;
    transition: opacity 0.12s;
    pointer-events: none;
  }

  .tag-label {
    position: absolute;
    transform: translate(-50%, 0);
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 0;
    border: none;
    background: none;
    text-align: center;
    cursor: pointer;
    z-index: 6;
  }

  .tag-name {
    font-weight: 700;
    letter-spacing: -0.02em;
    text-shadow:
      0 0 5px #fcfaf5,
      0 1px 0 #fcfaf5;
    /* Matches the dot's collapse curve and duration, so names shrinking away and group
       labels growing read as a single exchange rather than two effects. */
    transition: font-size 0.24s cubic-bezier(0.2, 0.9, 0.3, 1);
  }

  .stat-row {
    display: flex;
    align-items: center;
    justify-content: center;
    margin-top: 2px;
    font-family: ui-monospace, SFMono-Regular, monospace;
    color: #9c8b76;
  }

  .stat-row span {
    display: inline-flex;
    align-items: center;
  }

  .caption {
    position: absolute;
    left: 12px;
    top: 12px;
    z-index: 20;
    font-size: 0.75rem;
    letter-spacing: 0.01em;
    color: #9c8b76;
  }

  .controls {
    position: absolute;
    right: 12px;
    top: 12px;
    z-index: 20;
    display: flex;
    gap: 4px;
  }

  .controls button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border: 1px solid #efe6d6;
    border-radius: 7px;
    background: #ffffff;
    color: #4a4137;
    cursor: pointer;
    box-shadow: 0 1px 2px rgba(34, 30, 25, 0.08);
    transition:
      opacity 160ms ease,
      border-color 0.15s,
      background 0.15s,
      color 0.15s;
  }

  /* Phosphor has no semibold: every weight is its own drawn path, with the stroke width
     baked into the geometry (regular = 8 units on a 256 viewBox, bold = 12). Stroking
     the regular path adds half its width to each side, so 2 units lands at 10 — the
     midpoint. Targets `path` specifically because each icon also carries a full-bleed
     `<rect fill="none">`, which a stroke on the svg would turn into a visible box. */
  .controls button :global(svg path) {
    stroke: currentColor;
    stroke-width: 2;
  }

  .controls button:hover {
    border-color: #cbb89f;
  }

  .controls button.is-idle {
    opacity: 0;
    pointer-events: none;
  }

  /* The one control that holds a state rather than firing an action, so it is the one
     that gets colour. */
  .controls button.is-on {
    border-color: #cbb89f;
    background: #efe6d6;
    color: #342e27;
  }

  .hint {
    position: absolute;
    left: 12px;
    bottom: 10px;
    z-index: 20;
    margin: 0;
    font-size: 0.6875rem;
    color: #9c8b76;
  }

  .card {
    position: absolute;
    right: 12px;
    bottom: 12px;
    z-index: 30;
    width: min(17rem, calc(100% - 24px));
    padding: 12px 14px;
    border: 1px solid #efe6d6;
    border-radius: 10px;
    background: #ffffff;
    box-shadow: 0 8px 28px rgba(34, 30, 25, 0.14);
  }

  .card-close {
    position: absolute;
    right: 8px;
    top: 8px;
    display: inline-flex;
    padding: 3px;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: #9c8b76;
    cursor: pointer;
  }

  .card-close:hover {
    background: #efe6d6;
  }

  .card-head {
    display: flex;
    align-items: center;
    gap: 9px;
  }

  .avatar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border: 1px solid;
    border-radius: 50%;
    font-size: 0.75rem;
    font-weight: 700;
  }

  .card-name {
    display: block;
    font-size: 0.9375rem;
    font-weight: 700;
    color: #342e27;
  }

  .card-sub {
    display: block;
    font-size: 0.75rem;
    color: #9c8b76;
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 9px;
  }

  .chip {
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 0.6875rem;
    font-weight: 600;
  }

  .card-note {
    margin: 9px 0 0;
    font-size: 0.8125rem;
    line-height: 1.4;
    color: #4a4137;
  }

  .card-meta {
    margin: 6px 0 0;
    font-size: 0.6875rem;
    color: #9c8b76;
  }

  .relations {
    margin: 8px 0 0;
    padding: 8px 0 0;
    border-top: 1px solid #efe6d6;
    list-style: none;
    font-size: 0.75rem;
    line-height: 1.45;
    color: #4a4137;
  }

  .relations strong {
    font-weight: 600;
    color: #342e27;
  }

  @media (prefers-reduced-motion: reduce) {
    .dot,
    .dot-name,
    .disc,
    .tag-name,
    .controls button {
      transition: none;
    }
  }
</style>
