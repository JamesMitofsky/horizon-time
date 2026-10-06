/** @jsxImportSource react */
import { useMemo } from "react";
import { DAY_KEYS, intervalForDay, nowInZone, type DayKey } from "./hours";
import { BERRY, PAPER } from "./map-palette";
import { TimeRulerLazy } from "./TimeRulerLazy";
import type { Selected, SelectedSetter } from "./time-selection";
import type { Cafe } from "./types";

/**
 * Lifted from the coffee tracker
 * (packages/ui/src/components/cafe-map/TimeScrubber.tsx).
 *
 * The weekday bar, the "Now" escape hatch and the scrub dial — the control every
 * time-aware café surface steers itself with.
 *
 * Changed on the way over: `effectiveHours(c)` is `c.hours` (see ./cafe-status),
 * and the two places the tracker paints with its `primary` token — the selected
 * weekday and the "Now" button — take the berry literal instead. This site has a
 * `primary`, but it is near-black in light mode and near-white in dark, and the
 * selected day sitting directly above a map full of berry-ringed pins is the one
 * place on the exhibit where that difference is visible as a wrong colour rather
 * than as a neutral one.
 */

/**
 * The span the dial covers for a day: earliest opening to latest closing of any
 * café in the list. Exact bounds rather than a fixed 6a–10p window, so a day
 * whose cafés all shut at 4p does not spend a third of the dial on dead time.
 */
export function dayDomain(
  cafes: Cafe[],
  day: DayKey,
): { start: number; end: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const c of cafes) {
    const iv = intervalForDay(c.hours, day);
    if (!iv) continue;
    if (iv.open < min) min = iv.open;
    if (iv.close > max) max = iv.close;
  }
  if (!isFinite(min) || !isFinite(max)) {
    min = 6 * 60;
    max = 22 * 60;
  }
  return { start: min, end: max };
}

export function TimeScrubber({
  cafes,
  timeZone,
  selected,
  onChange,
  className = "",
}: {
  /** Solves the dial's domain — the cafés whose hours it has to cover. */
  cafes: Cafe[];
  /** IANA timezone of the city — anchors "Now". */
  timeZone: string;
  selected: Selected;
  onChange: SelectedSetter;
  className?: string;
}) {
  const domain = useMemo(
    () => dayDomain(cafes, selected.day),
    [cafes, selected.day],
  );

  function resetToNow() {
    const n = nowInZone(timeZone);
    onChange({ day: n.day, minutes: n.minutes, live: true });
  }

  return (
    // gap-4 between the weekday bar and the dial, matching the spacing they had
    // as siblings of the grouped-hours section this was lifted out of.
    <div className={`flex flex-col gap-4 ${className}`}>
      <div className="flex items-center gap-2">
        <div className="flex flex-1 divide-x divide-border overflow-hidden rounded-xs border border-border">
          {DAY_KEYS.map((d) => {
            const active = d === selected.day;
            return (
              <button
                key={d}
                type="button"
                onClick={() =>
                  onChange((prev) => ({ ...prev, day: d, live: false }))
                }
                className={`flex-1 cursor-pointer px-2 py-1 text-center text-xs transition-colors ${
                  active ? "" : "text-muted-foreground hover:text-foreground"
                }`}
                style={active ? { background: BERRY, color: PAPER } : undefined}
              >
                {d}
              </button>
            );
          })}
        </div>
        {/* Always rendered so the weekday bar's width doesn't shift when Now
            toggles; just hidden (keeps its layout space) while live. */}
        <button
          type="button"
          onClick={resetToNow}
          aria-hidden={selected.live}
          tabIndex={selected.live ? -1 : 0}
          className={`ml-2 flex cursor-pointer items-center self-stretch rounded-xs border px-1.5 text-xs ${
            selected.live ? "invisible" : ""
          }`}
          style={{ color: BERRY, borderColor: BERRY }}
        >
          Now
        </button>
      </div>

      {/* Scrubbable dial. Scrolls with the page (not sticky). Bottom padding
          clears the handle, which hangs below the axis. */}
      <div className="pt-3 pb-6">
        <TimeRulerLazy
          domain={domain}
          selected={selected}
          onChange={onChange}
        />
      </div>
    </div>
  );
}
