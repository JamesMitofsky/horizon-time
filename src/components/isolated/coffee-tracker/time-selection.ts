import type { DayKey } from "./hours";

/**
 * Lifted from the coffee tracker
 * (packages/ui/src/components/cafe-map/time-selection.ts), unchanged.
 *
 * What time the guide is showing, and whether it is still following the clock.
 *
 * Every surface in the guide reads this — map pins, the popup, the grouped-hours
 * buckets — so it sits in a module of its own rather than in the scrubber that
 * writes it. Types erase at build time, so importing one from `TimeRuler` costs
 * nothing today; what it costs is the next edit that needs a value from the same
 * file and quietly drops the `type` keyword, pulling framer-motion into whatever
 * chunk did that. A module with nothing to import cannot be the start of that
 * chain.
 */
export type Selected = { day: DayKey; minutes: number; live: boolean };

/** The window of minutes a ruler spans, as minutes since midnight. */
export type TimeDomain = { start: number; end: number };

export type SelectedSetter = (
  next: Selected | ((prev: Selected) => Selected),
) => void;
