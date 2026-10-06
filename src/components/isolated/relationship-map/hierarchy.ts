/**
 * Lifted from the relationship map: the graph schema (lib/schemas.ts, reduced to the
 * fields the map reads), the static hierarchy model (`buildHier`, from
 * components/ConstellationMap.tsx) and the count roll-up (lib/constellationHierarchy.ts).
 *
 * A graph is a flat bag of nodes + links, and every structural relationship is read
 * out of the link ENDPOINT TYPES rather than declared:
 *
 *   constellation → constellation   nesting (source is the parent)
 *   person        → constellation   membership
 *   person        → person          a relationship between two people
 *
 * What the port drops, and why: the original also lets a PERSON parent a group — a
 * group that hangs off someone rather than sitting in the tag tree — and resolves
 * tagless-but-connected people onto a host person, both of which need a live d3-force
 * simulation to settle. The demo graph has neither, so the whole simulation goes and
 * the layout is analytic and deterministic. Everything else — deepest-tag-wins homes,
 * the untagged bucket, deduped relation edges, rolled-up counts, stable root order,
 * hue assignment — is the original logic.
 */

// ── Schema ───────────────────────────────────────────────────────────────────
export interface PersonNode {
  id: string;
  type: "person";
  label: string;
  data: {
    /** When they were met — ISO date. */
    met?: string;
    /** Logged interactions, newest first or not; the map only takes the max date. */
    last_spoke?: { date: string; description?: string }[];
    notes?: string;
  };
}

export interface ConstellationNode {
  id: string;
  type: "constellation";
  label: string;
  description?: string;
}

export type GraphNode = PersonNode | ConstellationNode;

export interface GraphLink {
  id: string;
  source: string;
  target: string;
  /** Free-text note on how two people know each other. */
  relationshipContext?: string;
}

export interface GraphPayload {
  nodes: GraphNode[];
  links: GraphLink[];
}

// ── Palette ──────────────────────────────────────────────────────────────────
// Hues cycle across root constellations; untagged people use a neutral taupe.
// Kept as literals because the values feed colour math (alpha blends, gradients).
export type Hue = { dot: string; soft: string; deep: string };

export const HUES: Hue[] = [
  { dot: "#4E89AE", soft: "#D9E9F2", deep: "#3C6B89" }, // sky
  { dot: "#C75D72", soft: "#F8DEE2", deep: "#A6485C" }, // rose
  { dot: "#5F9468", soft: "#DEEBDA", deep: "#4B7553" }, // sage
  { dot: "#D69325", soft: "#FBEFCE", deep: "#A9711A" }, // honey
  { dot: "#8A6FB8", soft: "#E7DEF1", deep: "#6E559A" }, // lilac
  { dot: "#E8633F", soft: "#FDEEE9", deep: "#C24A2A" }, // coral
  { dot: "#C16A45", soft: "#F3DFD2", deep: "#9E5233" }, // clay
];

export const NEUTRAL: Hue = {
  dot: "#9c8b76",
  soft: "#efe6d6",
  deep: "#756755",
};

/** Synthetic root holding everyone who belongs to no constellation. */
export const UNTAGGED = "__untagged";

export const hexA = (hex: string, al: number) => {
  const c = hex.replace("#", "");
  return `rgba(${parseInt(c.slice(0, 2), 16)},${parseInt(c.slice(2, 4), 16)},${parseInt(c.slice(4, 6), 16)},${al})`;
};

// ── Model ────────────────────────────────────────────────────────────────────
export interface MPerson {
  id: string;
  name: string;
  tagIds: string[]; // all membership tag ids, sorted
  rootId: string; // root constellation (or UNTAGGED)
  homeTagId: string | null; // deepest membership tag; null = untagged
  node: PersonNode;
}

/**
 * "Closeness" proxy for ordering members inside a disc: the newest contact moment —
 * the most recent `last_spoke` interaction, falling back to when they were met. Higher
 * = more recent = packed nearer the disc centre.
 */
export const recencyOf = (p: MPerson) => {
  const ls = p.node.data.last_spoke;
  const last = ls?.length
    ? Math.max(...ls.map((s) => +new Date(s.date)))
    : -Infinity;
  return Math.max(
    last,
    p.node.data.met ? +new Date(p.node.data.met) : -Infinity,
  );
};

export interface HierModel {
  tagById: Map<string, ConstellationNode>;
  tagIds: Set<string>;
  parentOf: Map<string, string>;
  childrenOf: Map<string, string[]>;
  depthOf: Map<string, number>;
  rootOf: Map<string, string>;
  roots: string[]; // every parentless tag (incl. empty), label order; UNTAGGED last
  relationLinks: {
    id: string;
    source: string;
    target: string;
    context?: string;
  }[];
  directMembers: Map<string, MPerson[]>;
  rolledUpCount: Map<string, number>;
  descendantCount: Map<string, number>; // total descendant groups (all depths) per tag
  rootHue: Map<string, Hue>;
  hasUntagged: boolean;
  people: MPerson[];
  peopleById: Map<string, MPerson>;
}

/**
 * Roll member counts up the constellation tree: each constellation's count is its
 * own direct members plus those of every descendant. `homeTagOf` maps a person id
 * to the single constellation they are displayed under (their deepest membership),
 * so a person is counted exactly once no matter how many tags they hold. Cycle-
 * guarded — the tag graph may contain a cycle, so a node already on the current
 * DFS path is not re-entered, and results are memoised across shared sub-trees.
 */
export function computeRolledUpCounts(
  homeTagOf: Map<string, string>,
  childrenOf: Map<string, string[]>,
  allTagIds: Iterable<string>,
): Map<string, number> {
  // Direct counts: how many people call each tag home.
  const direct = new Map<string, number>();
  for (const tagId of homeTagOf.values()) {
    direct.set(tagId, (direct.get(tagId) ?? 0) + 1);
  }

  const rolled = new Map<string, number>();
  const walk = (id: string, onPath: Set<string>): number => {
    const cached = rolled.get(id);
    if (cached !== undefined) return cached;
    if (onPath.has(id)) return 0; // cycle: don't re-enter a node on the current path
    onPath.add(id);
    let total = direct.get(id) ?? 0;
    for (const child of childrenOf.get(id) ?? []) total += walk(child, onPath);
    onPath.delete(id);
    rolled.set(id, total);
    return total;
  };
  for (const id of allTagIds) walk(id, new Set());
  return rolled;
}

/** Ancestor chain of a tag, root → direct parent. */
export function ancestorsOf(
  id: string,
  parentOf: Map<string, string>,
): string[] {
  const chain: string[] = [];
  const visited = new Set<string>();
  let current = parentOf.get(id);
  while (current && !visited.has(current)) {
    chain.unshift(current);
    visited.add(current);
    current = parentOf.get(current);
  }
  return chain;
}

// ── Static hierarchy model ───────────────────────────────────────────────────
export function buildHier(payload: GraphPayload): HierModel {
  const tags = payload.nodes.filter(
    (n): n is ConstellationNode => n.type === "constellation",
  );
  const people = payload.nodes.filter(
    (n): n is PersonNode => n.type === "person",
  );
  const tagIds = new Set(tags.map((t) => t.id));
  const personIds = new Set(people.map((p) => p.id));
  const tagById = new Map(tags.map((t) => [t.id, t]));

  // Nesting: a constellation→constellation link makes the source the parent.
  const parentOf = new Map<string, string>();
  const childrenOf = new Map<string, string[]>();
  for (const l of payload.links) {
    if (!tagIds.has(l.source) || !tagIds.has(l.target)) continue;
    parentOf.set(l.target, l.source);
    (
      childrenOf.get(l.source) ?? childrenOf.set(l.source, []).get(l.source)!
    ).push(l.target);
  }

  // Depth + root of every tag, walking the parent chain (cycle-safe).
  const depthOf = new Map<string, number>();
  const rootOf = new Map<string, string>();
  for (const id of tagIds) {
    let d = 0;
    let cur = id;
    const seen = new Set<string>();
    while (parentOf.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      cur = parentOf.get(cur)!;
      d++;
    }
    depthOf.set(id, d);
    rootOf.set(id, cur);
  }

  // Membership = person belongs to constellation, in either link direction. Deduped.
  const memberTags = new Map<string, string[]>();
  const memberPairs = new Set<string>();
  for (const l of payload.links) {
    const pair =
      personIds.has(l.source) && tagIds.has(l.target)
        ? `${l.source}|${l.target}`
        : tagIds.has(l.source) && personIds.has(l.target)
          ? `${l.target}|${l.source}`
          : null;
    if (pair) memberPairs.add(pair);
  }
  for (const pair of memberPairs) {
    const [person, tag] = pair.split("|");
    (memberTags.get(person) ?? memberTags.set(person, []).get(person)!).push(
      tag,
    );
  }

  // Each person's home = their deepest membership tag (drives where their dot lives).
  const homeTagOf = new Map<string, string>();
  const peopleM: MPerson[] = people.map((node) => {
    const mine = (memberTags.get(node.id) ?? []).slice().sort();
    const homeTagId = mine.length
      ? mine.reduce(
          (best, t) =>
            (depthOf.get(t) ?? 0) > (depthOf.get(best) ?? 0) ? t : best,
          mine[0],
        )
      : null;
    if (homeTagId) homeTagOf.set(node.id, homeTagId);
    const rootId = homeTagId ? (rootOf.get(homeTagId) ?? homeTagId) : UNTAGGED;
    return {
      id: node.id,
      name: node.label,
      tagIds: mine,
      rootId,
      homeTagId,
      node,
    };
  });

  // Direct members keyed by home tag; the tagless land in the UNTAGGED bucket.
  const directMembers = new Map<string, MPerson[]>();
  for (const p of peopleM) {
    const key = p.homeTagId ?? UNTAGGED;
    (directMembers.get(key) ?? directMembers.set(key, []).get(key)!).push(p);
  }

  // Person↔person relations to draw (undirected, deduped).
  const relSeen = new Set<string>();
  const relationLinks: {
    id: string;
    source: string;
    target: string;
    context?: string;
  }[] = [];
  for (const l of payload.links) {
    if (!personIds.has(l.source) || !personIds.has(l.target)) continue;
    const key =
      l.source < l.target
        ? `${l.source}|${l.target}`
        : `${l.target}|${l.source}`;
    if (relSeen.has(key)) continue;
    relSeen.add(key);
    relationLinks.push({
      id: `rel:${key}`,
      source: l.source,
      target: l.target,
      context: l.relationshipContext,
    });
  }

  const rolledUpCount = computeRolledUpCounts(homeTagOf, childrenOf, tagIds);
  const hasUntagged = (directMembers.get(UNTAGGED)?.length ?? 0) > 0;
  rolledUpCount.set(UNTAGGED, directMembers.get(UNTAGGED)?.length ?? 0);

  // Total groups downstream of each tag — every descendant constellation at any
  // depth, not just direct children. Drives the "n groups" stat. Memoised + cycle-
  // guarded (only cached once fully summed, so a cycle can't poison a partial).
  const descendantCount = new Map<string, number>();
  const countDesc = (id: string, onPath: Set<string>): number => {
    const cached = descendantCount.get(id);
    if (cached !== undefined) return cached;
    if (onPath.has(id)) return 0;
    onPath.add(id);
    let total = 0;
    for (const ch of childrenOf.get(id) ?? []) {
      if (tagIds.has(ch)) total += 1 + countDesc(ch, onPath);
    }
    onPath.delete(id);
    descendantCount.set(id, total);
    return total;
  };
  for (const id of tagIds) countDesc(id, new Set());

  // Roots = every parentless tag (structural, so empty groups show too). Ordered by a
  // STABLE key (label, id tiebreak) — NOT by member count, which made the ring reshuffle
  // whenever an add tipped two near-tied roots past each other, moving the disc you were
  // aiming at out from under the cursor. A label order is fixed regardless of counts.
  const roots = tags
    .map((t) => t.id)
    .filter((id) => !parentOf.has(id))
    .sort(
      (a, b) =>
        (tagById.get(a)?.label ?? "").localeCompare(
          tagById.get(b)?.label ?? "",
        ) || (a < b ? -1 : a > b ? 1 : 0),
    );
  if (hasUntagged) roots.push(UNTAGGED);

  const rootHue = new Map<string, Hue>();
  let hi = 0;
  for (const r of roots)
    rootHue.set(r, r === UNTAGGED ? NEUTRAL : HUES[hi++ % HUES.length]);

  const peopleById = new Map(peopleM.map((p) => [p.id, p]));
  return {
    tagById,
    tagIds,
    parentOf,
    childrenOf,
    depthOf,
    rootOf,
    roots,
    relationLinks,
    directMembers,
    rolledUpCount,
    descendantCount,
    rootHue,
    hasUntagged,
    people: peopleM,
    peopleById,
  };
}
