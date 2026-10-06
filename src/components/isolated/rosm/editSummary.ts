// Lifted from the rosm monorepo (@rosm/core `editSummary.ts`). In the app this
// is shared by the server edit route, which performs the real OSM write, and
// the client outbox, which shows the summary optimistically before that write
// lands — one function so the two can never describe the same edit differently.
// The exhibit only ever runs the optimistic half; nothing is written anywhere.
import type { EditAction, EditExtras } from "./types";

// Local YYYY-MM-DD. Safe in the browser (no node deps), mirrors lib/osm todayIso
// so the optimistic client summary matches what the server will write.
export function todayLocal(): string {
  return new Date().toISOString().slice(0, 10);
}

// Human-readable summary of an edit.
export function editSummary(
  action: EditAction | "broken",
  tagKey: string,
  today: string,
  extras?: EditExtras,
): string {
  let base: string;
  switch (action) {
    case "confirm":
      base = `confirmed · check_date=${today}`;
      break;
    case "broken":
      base = `marked working but broken · check_date=${today}`;
      break;
    case "out_of_order":
      base = `${tagKey} → disused:${tagKey} · check_date=${today}`;
      break;
    case "removed":
      base = `${tagKey} → abandoned:${tagKey} · check_date=${today}`;
      break;
  }
  // Mirror applyAction's gating so the optimistic summary matches the OSM write.
  if (extras?.seasonal && action === "confirm") {
    base += " · seasonal=yes";
  }
  if (extras?.audience && action === "confirm") {
    // drinking_water=yes is redundant on a drinking_water primary, so only the
    // informative =no (dogs-only) is surfaced; dog=* always is.
    if (extras.audience === "dogs") base += " · drinking_water=no";
    base += ` · dog=${extras.audience === "humans" ? "no" : "yes"}`;
  }
  if (extras?.dispenser && action === "confirm") {
    // bottle=* is redundant on fountain=bottle_refill, so surface it only on a
    // bubbler (=yes for "both", =no for bubbler-only).
    if (extras.dispenser === "bottle") {
      base += " · fountain=bottle_refill";
    } else {
      base += ` · fountain=bubbler · bottle=${extras.dispenser === "both" ? "yes" : "no"}`;
    }
  }
  if (extras?.note) base += " · note added";
  return base;
}
