/**
 * What the planner's two time fields share: each is drawn as segments that
 * take typed digits and arrow keys, as the browser's own `<input
 * type="time">` does (components/islands/LocalTimeField.svelte,
 * HorizonTimeField.svelte).
 */

/** How long a pause ends a run of typed digits, as in a native field. */
export const TYPEAHEAD_MS = 1000;

export const pad2 = (n: number) => String(n).padStart(2, "0");

/** `n` brought into `min`–`max`, wrapping round at either end. */
export function wrapWithin(n: number, min: number, max: number) {
  const span = max - min + 1;
  return min + ((((n - min) % span) + span) % span);
}

/** How a segment is drawn: no box of its own, shaded while it has focus. */
export const segmentClass =
  "rounded-sm px-0.5 outline-none focus:bg-gray-200 dark:focus:bg-gray-700";

/**
 * The digits typed into a field's focused segment so far. They build a
 * number until it can't grow without passing the segment's maximum, and
 * then the segment is full and focus moves on. A pause starts the run over,
 * and so does `reset`, called as focus arrives or a separator is typed.
 *
 * It also remembers where the digits last moved focus on to, because a
 * separator typed straight after only repeats that move: `9:05` fills the
 * hours at the `9`, so the colon has to leave focus on the minutes rather
 * than send it on past them.
 */
export function digitTyper(now: () => number = Date.now) {
  let typed = "";
  let typedAt = 0;
  let advancedInto: string | null = null;
  return {
    reset() {
      typed = "";
    },
    /** Digits filled a segment and moved focus on to `part`. */
    advanced(part: string) {
      advancedInto = part;
    },
    /** Whether a separator typed in `part` should move focus on: not when
        the digits before it already did. */
    separatorMoves(part: string) {
      const moves = advancedInto !== part;
      advancedInto = null;
      return moves;
    },
    /** Takes one digit into a segment that runs up to `max`. */
    type(digit: string, max: number): { value: number; full: boolean } {
      const at = now();
      advancedInto = null;
      typed = at - typedAt > TYPEAHEAD_MS ? digit : typed + digit;
      typedAt = at;
      if (Number(typed) > max) typed = digit;
      const value = Number(typed);
      const full = typed.length === 2 || value * 10 > max;
      if (full) typed = "";
      return { value, full };
    },
  };
}
