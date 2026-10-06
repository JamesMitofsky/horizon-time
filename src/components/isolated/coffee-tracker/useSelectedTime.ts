import { useEffect, useState } from "react";
import { nowInZone } from "./hours";
import type { Selected } from "./time-selection";

/**
 * Lifted from the coffee tracker (packages/ui/src/hooks/useSelectedTime.ts),
 * unchanged.
 *
 * The day + minute every time-aware café surface reads, and the ticker that
 * keeps it honest while nobody has scrubbed.
 *
 * `live` is the whole point of the pair: it starts true and the interval below
 * follows the city's clock, so a page left open past a closing time re-dims on
 * its own rather than freezing on whatever minute it mounted at. The moment the
 * user drags the ruler or picks a weekday, the scrubber sets `live: false` and
 * the ticker stands down — a slider that snapped back to now every 60 seconds
 * would be unusable. `Now` flips it back on.
 */
export function useSelectedTime(
  /** IANA zone of the city being shown — the clock this follows. */
  timeZone: string,
  /** Opens on this instead of the current time (a shared link, a test). */
  initialSelected?: Selected,
) {
  const [selected, setSelected] = useState<Selected>(
    () => initialSelected ?? { ...nowInZone(timeZone), live: true },
  );

  useEffect(() => {
    if (!selected.live) return;
    const tick = () => {
      const n = nowInZone(timeZone);
      setSelected((prev) => {
        if (prev.day === n.day && prev.minutes === n.minutes && prev.live)
          return prev;
        return { day: n.day, minutes: n.minutes, live: true };
      });
    };
    tick(); // snap to real current time on mount (and whenever live re-enables)
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, [selected.live, timeZone]);

  return [selected, setSelected] as const;
}
