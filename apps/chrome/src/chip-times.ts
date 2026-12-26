/**
 * Calendar writes an event's clock times on its chip in the grid, `1:15 –
 * 3:15pm`, and the content script covers them with the same times read in
 * Horizon Time. This finds those times in a chip's text and settles which
 * hours of its day they are.
 *
 * The text alone is ambiguous where Calendar leaves out a meridiem
 * (`1:15 – 3:15pm`), writes `12am` for an end at midnight, or the event began
 * the day before, and a chip's place in the grid is only as exact as a pixel.
 * So the minutes come from the text and the hour from whichever of the
 * text's possible hours lies nearest where the chip is drawn.
 */

export interface ClockText {
  /** Where the times are in the text, to cover them. */
  index: number;
  length: number;
  /** The start, and the end where the chip shows one. */
  times: [start: ClockReading] | [start: ClockReading, end: ClockReading];
}

export interface ClockReading {
  hour: number;
  minute: number;
  meridiem: "am" | "pm" | null;
}

const TIME = String.raw`(\d{1,2})(?::(\d{2}))?\s?(?:([ap])\.?\s?m\b\.?)?`;
const BEFORE = String.raw`(?<![\d:])`;
const AFTER = String.raw`(?![\d:])`;
const RANGE = new RegExp(`${BEFORE}${TIME}\\s*[–—-]\\s*${TIME}${AFTER}`, "giu");
const SINGLE = new RegExp(`${BEFORE}${TIME}${AFTER}`, "giu");

function reading(
  hour: string | undefined,
  minute: string | undefined,
  meridiem: string | undefined,
): ClockReading | null {
  if (hour === undefined) return null;
  const h = Number(hour);
  const m = minute === undefined ? 0 : Number(minute);
  const half = meridiem ? (meridiem.toLowerCase() as "a" | "p") : null;
  if (m > 59 || h > 24 || (half && (h === 0 || h > 12))) return null;
  return { hour: h, minute: m, meridiem: half ? `${half}m` : null };
}

/** The first clock time or range of them in `text`: a range, or a single
    time with minutes or a meridiem, so a bare number in a title isn't one. */
export function findClockText(text: string): ClockText | null {
  for (const match of text.matchAll(RANGE)) {
    const start = reading(match[1], match[2], match[3]);
    const end = reading(match[4], match[5], match[6]);
    if (start && end)
      return {
        index: match.index,
        length: match[0].trimEnd().length,
        times: [start, end],
      };
  }
  for (const match of text.matchAll(SINGLE)) {
    if (match[2] === undefined && match[3] === undefined) continue;
    const start = reading(match[1], match[2], match[3]);
    if (start)
      return {
        index: match.index,
        length: match[0].trimEnd().length,
        times: [start],
      };
  }
  return null;
}

/** The hours past its day's midnight that `time` can be, the day before and
    after included. */
function candidates({ hour, minute, meridiem }: ClockReading): number[] {
  const bases =
    meridiem === "am"
      ? [hour % 12]
      : meridiem === "pm"
        ? [(hour % 12) + 12]
        : hour > 12
          ? [hour]
          : [hour % 12, (hour % 12) + 12];
  return bases.flatMap((base) =>
    [-24, 0, 24].map((day) => base + day + minute / 60),
  );
}

/** Which of `time`'s possible hours lies nearest `near`, where the chip
    places it. */
export function resolveHours(time: ClockReading, near: number): number {
  return candidates(time).reduce((best, hours) =>
    Math.abs(hours - near) < Math.abs(best - near) ? hours : best,
  );
}
