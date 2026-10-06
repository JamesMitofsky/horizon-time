// Lifted from the rosm monorepo (@rosm/core `schemas.ts`, `stores/run.ts`,
// `stores/outbox.ts`), where a runner surveys OpenStreetMap drinking fountains
// along a route and writes the results back to OSM.
//
// There the shapes are zod schemas, because they sit on the boundary between
// Overpass, the OSM API and the client and get parsed at every crossing. The
// exhibit never parses anything — its data is the frozen literal in
// `demoRoute.ts` — so only the types survive the move.

/** A point fetched from OSM (Overpass), with its raw tags. */
export type Fountain = {
  /** OSM node id. */
  id: number;
  lat: number;
  lon: number;
  tags: Record<string, string>;
};

/** State the surveyor records on arrival. */
export type EditAction = "confirm" | "broken" | "out_of_order" | "removed";

/**
 * Who the water source is intended for. Maps to `drinking_water=*` (human
 * potability) + `dog=*` on the node.
 */
export type Audience = "humans" | "dogs" | "both";

/** How the water is dispensed. Maps to `fountain=bubbler` + `bottle=*`. */
export type Dispenser = "bubbler" | "bottle" | "both";

/**
 * Optional advanced OSM facts recorded alongside an action. These become real
 * node tags, unlike a local-only comment.
 */
export type EditExtras = {
  /** `seasonal=yes`: source runs only part of the year. */
  seasonal?: boolean;
  audience?: Audience;
  dispenser?: Dispenser;
  /** OSM `note=*`: public free-text on the node. Capped at 255 chars. */
  note?: string;
};

/** A stop's state within a run — an {@link EditAction}, plus the two non-edits. */
export type StopStatus =
  "pending" | "confirm" | "broken" | "out_of_order" | "removed" | "skipped";

/** Where an edit has got to on its way from the device to OSM. */
export type SyncState = "pending" | "sending" | "sent" | "failed";
