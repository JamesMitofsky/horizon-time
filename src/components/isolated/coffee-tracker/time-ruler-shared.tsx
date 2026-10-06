/** @jsxImportSource react */
import { formatMinutes } from "./hours";
import type { TimeDomain } from "./time-selection";

/**
 * Lifted from the coffee tracker
 * (packages/ui/src/components/cafe-map/time-ruler-shared.tsx).
 *
 * Everything the dial needs to *look* right, with no animation library in it.
 *
 * The dial is rendered twice: once statically, the moment the page loads, and
 * again by `TimeRuler` once framer-motion has arrived to make it draggable. Both
 * must produce the same pixels, so everything that decides those pixels — the
 * tick positions, the track's offset, the centre-magnification curve, the class
 * names — lives here rather than in either of them. What differs between the two
 * is only which library moves the numbers.
 *
 * Nothing in this file imports framer-motion, which is the point: it is what
 * lets the visible dial ship in the eager chunk while the ~23.5 KB (gzipped)
 * that reads a drag gesture waits.
 *
 * Two things changed on the way over, both about where the dial now sits.
 *
 * The colour classes are this site's tokens rather than the tracker's
 * (`text-foreground-muted` → `text-muted-foreground`, and the tick marks
 * likewise): unlike the popup, which floats on its own white paper, the dial
 * sits on the page and has to read in dark mode.
 *
 * `RULER_ROOT_CLASS` lost its mobile full-bleed. In the tracker the dial breaks
 * out to the viewport edges on a phone (`w-screen` plus a margin cancelling the
 * ancestor's padding), because there it is a page-width control. Here it is one
 * exhibit inside a prose column, and a strip running edge to edge under a map
 * that stops short of them reads as a different component altogether.
 */

export type TickKind = "major" | "hour" | "half";

/** Horizontal zoom of the track, in pixels per minute. */
export const SLIDE_PX_PER_MIN = 1.4;

/** Distance, in px, over which a tick's magnification decays to nothing. */
const TICK_FALLOFF_PX = 72;

// Ticks every `step` minutes. Hours where `(hour % labelEveryHours) === 0` get a
// label ("major"); other whole hours render as unlabeled marks ("hour"); sub-hour
// ticks render as light marks ("half"). Defaults match the original axis: a tick
// every 30 min, labels every other hour.
export function hourlyTicks(
  start: number,
  end: number,
  {
    step = 30,
    labelEveryHours = 2,
  }: { step?: number; labelEveryHours?: number } = {},
): { t: number; kind: TickKind }[] {
  const ticks: { t: number; kind: TickKind }[] = [];
  const first = Math.ceil(start / step) * step;
  for (let t = first; t <= end; t += step) {
    const onHour = t % 60 === 0;
    if (!onHour) {
      ticks.push({ t, kind: "half" });
    } else if ((t / 60) % labelEveryHours === 0) {
      ticks.push({ t, kind: "major" });
    } else {
      ticks.push({ t, kind: "hour" });
    }
  }
  return ticks;
}

/**
 * How much a tick grows as it nears the centre arrow.
 *
 * `signedDistancePx` is the tick's offset along the track plus the track's own
 * offset — its distance from the viewport centre. Squared so only the very
 * centre pops rather than a broad swell.
 */
export function tickScale(signedDistancePx: number): number {
  const k = Math.max(0, 1 - Math.abs(signedDistancePx) / TICK_FALLOFF_PX);
  return 1 + 0.6 * k * k;
}

/** The minute↔pixel conversions, all derived from one domain. */
export function rulerGeometry(domain: TimeDomain) {
  const span = domain.end - domain.start;
  const PX = SLIDE_PX_PER_MIN;
  const clampMin = (m: number) =>
    Math.max(domain.start, Math.min(domain.end, m));
  const snapMin = (m: number) => clampMin(Math.round(m / 30) * 30);
  // x that centres minute m. Clamp first so a selection outside the day's domain
  // (e.g. live "now" before the earliest open / after the latest close) pins the
  // track to the nearest edge instead of sliding out of range.
  const minToX = (m: number) => -(clampMin(m) - domain.start) * PX;
  const xToMin = (px: number) => domain.start - px / PX;
  const snapX = (px: number) => minToX(snapMin(xToMin(px)));
  return {
    span,
    PX,
    clampMin,
    snapMin,
    minToX,
    xToMin,
    snapX,
    /** x bound for the latest time; the right bound is 0. */
    xLeft: -span * PX,
    /** The track is wider than its viewport by the full span. */
    trackWidth: `calc(100% + ${span * PX}px)`,
    /** Left offset that centres minute=domain.start over the viewport at x=0. */
    tickLeft: (t: number) =>
      `calc(50% - ${(span * PX) / 2}px + ${(t - domain.start) * PX}px)`,
    /** A tick's distance along the track from minute=domain.start. */
    tickOffset: (t: number) => (t - domain.start) * PX,
  };
}

/** Fills the column it is given. h-9 gives a comfortable touch target. */
export const RULER_ROOT_CLASS =
  "text-muted-foreground relative h-9 w-full text-[10px] select-none";

/** Viewport: clips the wider track and fades its edges. */
export const RULER_VIEWPORT_CLASS = "absolute inset-0 overflow-hidden";
export const RULER_VIEWPORT_STYLE = {
  maskImage:
    "linear-gradient(to right, transparent, black 12%, black 88%, transparent)",
  WebkitMaskImage:
    "linear-gradient(to right, transparent, black 12%, black 88%, transparent)",
} as const;

export const RULER_TRACK_CLASS = "absolute inset-y-0 left-0";

export const HANDLE_CLASS =
  "focus-visible:ring-foreground/30 absolute top-full left-1/2 z-30 flex h-9 w-11 -translate-x-1/2 items-start justify-center rounded-xs pt-0.5 outline-none focus-visible:ring-2";

/** One tick's marks. The wrapper that scales it is the caller's business. */
export function TickBody({ t, kind }: { t: number; kind: TickKind }) {
  if (kind === "major") {
    return (
      <>
        <span className="leading-none">{formatMinutes(t)}</span>
        <span className="relative z-20 mt-0.5 h-2.5 w-px bg-muted-foreground" />
      </>
    );
  }
  if (kind === "hour") {
    return (
      <span className="relative z-20 mt-3 h-1.5 w-px bg-muted-foreground/60" />
    );
  }
  // Half-hour: taller than the quarter-hour marks.
  if (t % 60 === 30) {
    return (
      <span className="relative z-20 mt-3 h-1.5 w-px bg-muted-foreground/50" />
    );
  }
  return (
    <span className="relative z-20 mt-3.5 h-1 w-px bg-muted-foreground/40" />
  );
}
