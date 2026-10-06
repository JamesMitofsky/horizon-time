/**
 * Lifted from the coffee tracker
 * (packages/domain/src/data/local-cafes/cafe-status.ts).
 *
 * Is this café open / closing soon / on wifi at a given day + minute — the three
 * questions the guide asks of every café on every slider move. The map dims pins
 * with them and the pin rings colour themselves with them.
 *
 * They live apart from the components that read them for a reason worth keeping:
 * in the tracker their old home was the hours chart, which imports the time
 * scrubber, which imports framer-motion — so the map's filter predicates held a
 * hard module edge to a 127 KB animation library, and no amount of lazy-loading
 * the scrubber could break it while a value import pointed that way. Nothing
 * here touches React.
 *
 * One thing is missing: the tracker reads hours through `effectiveHours`, which
 * swaps in a second schedule for the café inside a House office building on days
 * the House is in session. The session calendar did not come over (see
 * ./cafes), so hours are read straight off the café.
 *
 * `sel` is structural rather than the scrubber's `Selected` on purpose: these
 * need a day and a minute, not whether the user is tracking live time.
 */
import {
  intervalForDay,
  isOpenAt,
  openBucket,
  parseDailyHours,
  resolveWifiHours,
} from "./hours";
import type { Cafe, TimePoint } from "./types";

export function isCafeOpenAt(cafe: Cafe, sel: TimePoint): boolean {
  return isOpenAt(intervalForDay(cafe.hours, sel.day), sel.minutes);
}

/** True when the cafe is open but within the closing-soon window at `sel`. */
export function isCafeClosingSoonAt(cafe: Cafe, sel: TimePoint): boolean {
  return (
    openBucket(intervalForDay(cafe.hours, sel.day), sel.minutes) ===
    "closing-soon"
  );
}

export function isCafeWifiAt(cafe: Cafe, sel: TimePoint): boolean {
  const resolved = resolveWifiHours(cafe.hours, cafe.wifi);
  if (!resolved) return false;
  return isOpenAt(parseDailyHours(resolved[sel.day]), sel.minutes);
}
