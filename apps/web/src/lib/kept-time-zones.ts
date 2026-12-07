/**
 * The other cities the planner once kept on the reader's device, in
 * `localStorage`, so it opened with them each visit. The planner reads in one
 * city now and keeps none, so what an earlier visit left there is removed
 * rather than left behind, unread, for good.
 */

const KEY = "horizon-time:time-zones";

/** Removes the cities an earlier visit kept, if there are any. */
export function forgetKeptTimeZones() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* Storage that is missing or refused holds nothing to remove. */
  }
}
