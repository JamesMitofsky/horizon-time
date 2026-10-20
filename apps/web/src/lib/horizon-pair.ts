/**
 * The two halves of a Horizon reading, as the site shows them together: the
 * reading itself, counted from or to the nearer crossing, and its flipside,
 * counted from or to the farther one. `5:18 pastset` and `7:11 tilrise` name
 * the same instant, and the standard pairs them to situate a reader fully, so
 * wherever the site shows the one it shows the other beneath or beside it,
 * smaller: the nearer crossing still decides which is the reading.
 *
 * Imported relatively by modules the Astro config loads (horizon-moment.ts),
 * so this one uses no `@/` alias either.
 */
import {
  horizonFlipside,
  horizonTime,
  type HorizonCoordinates,
  type HorizonTime,
} from "@horizon-time/core";

export interface HorizonPair {
  reading: HorizonTime;
  flipside: HorizonTime;
}

/** Both halves at `at` and `place`, or null where the sun doesn't cross the
    horizon often enough to bracket it. The two are null together, since both
    are counted between the same pair of crossings. */
export function horizonPair(
  at: Date,
  place: HorizonCoordinates,
): HorizonPair | null {
  const reading = horizonTime(at, place);
  const flipside = horizonFlipside(at, place);
  return reading && flipside ? { reading, flipside } : null;
}

/** `5:18 pastset`. */
export const readingText = ({
  display,
  label,
}: Pick<HorizonTime, "display" | "label">) => `${display} ${label}`;

/** `5:18 pastset (7:11 tilrise)`: the pair as one line of plain text, for
    where there is no type to set the flipside smaller in — a title, a
    calendar event, a screen reader's announcement. The parentheses keep the
    reading first and the pair one item in a line that separates others with
    `·`. */
export const pairText = ({ reading, flipside }: HorizonPair) =>
  `${readingText(reading)} (${readingText(flipside)})`;
