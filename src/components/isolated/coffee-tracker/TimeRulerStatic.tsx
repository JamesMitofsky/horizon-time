/** @jsxImportSource react */
import { useMemo } from "react";
import { ArrowUpIcon } from "@phosphor-icons/react";
import { formatMinutes } from "./hours";
import { BERRY } from "./map-palette";
import type { Selected, TimeDomain, SelectedSetter } from "./time-selection";
import {
  HANDLE_CLASS,
  RULER_ROOT_CLASS,
  RULER_TRACK_CLASS,
  RULER_VIEWPORT_CLASS,
  RULER_VIEWPORT_STYLE,
  TickBody,
  hourlyTicks,
  rulerGeometry,
  tickScale,
} from "./time-ruler-shared";

/**
 * Lifted from the coffee tracker
 * (packages/ui/src/components/cafe-map/TimeRulerStatic.tsx), unchanged but for
 * the arrow's colour, which was `text-primary` — a token this site has, but one
 * that resolves to near-black here and to the tracker's berry there. It is the
 * one accent on the dial, so it is stated as the literal.
 *
 * The dial as it looks standing still — every tick, every label, positioned
 * exactly where the draggable one puts them, with no animation library behind it.
 *
 * This is what the page renders for the first moment in the browser, so the
 * timeline is *there* from the first paint rather than appearing once a chunk
 * lands. `TimeRuler` replaces it in place once framer-motion has loaded; because
 * both read their geometry from `time-ruler-shared`, the swap changes no pixels
 * — it only makes the thing respond to a finger.
 *
 * What is missing is strictly interaction: drag, flick momentum, wheel scrub,
 * tap-to-seek, and the spring that glides the track when the selection changes
 * elsewhere. Keyboard control is kept, because it costs nothing here — the track
 * is positioned from `selected.minutes`, so a key press simply re-renders it at
 * the new offset instead of animating there.
 */
export function TimeRulerStatic({
  domain,
  selected,
  onChange,
  className = "",
}: {
  domain: TimeDomain;
  selected: Selected;
  onChange: SelectedSetter;
  className?: string;
}) {
  const geo = rulerGeometry(domain);
  const ticks = useMemo(
    () =>
      hourlyTicks(domain.start, domain.end, { step: 30, labelEveryHours: 1 }),
    [domain.start, domain.end],
  );

  // The one number the whole dial hangs off. Framer holds this in a MotionValue
  // and drives it from a gesture; here it is simply derived from the selection.
  const x = geo.minToX(selected.minutes);

  function setMinutes(next: number) {
    onChange((prev) => ({
      ...prev,
      minutes: Math.max(domain.start, Math.min(domain.end, next)),
      live: false,
    }));
  }

  function onHandleKeyDown(e: React.KeyboardEvent<HTMLSpanElement>) {
    switch (e.key) {
      case "ArrowLeft":
      case "ArrowDown":
        e.preventDefault();
        setMinutes(selected.minutes - 30);
        break;
      case "ArrowRight":
      case "ArrowUp":
        e.preventDefault();
        setMinutes(selected.minutes + 30);
        break;
      case "Home":
        e.preventDefault();
        setMinutes(domain.start);
        break;
      case "End":
        e.preventDefault();
        setMinutes(domain.end);
        break;
    }
  }

  return (
    <div className={`${RULER_ROOT_CLASS} ${className}`}>
      <div className={RULER_VIEWPORT_CLASS} style={RULER_VIEWPORT_STYLE}>
        <div
          className={RULER_TRACK_CLASS}
          // `translateX` in a plain transform, which is what framer's `x` compiles
          // down to as well — so the two renders agree byte for byte on position.
          style={{ transform: `translateX(${x}px)`, width: geo.trackWidth }}
        >
          {ticks.map(({ t, kind }) => (
            <span
              key={t}
              className="absolute top-0 flex -translate-x-1/2 flex-col items-center"
              style={{ left: geo.tickLeft(t) }}
            >
              <span
                className="flex origin-top flex-col items-center"
                style={{
                  transform: `scale(${tickScale(geo.tickOffset(t) + x)})`,
                }}
              >
                <TickBody t={t} kind={kind} />
              </span>
            </span>
          ))}
        </div>
      </div>

      <span
        role="slider"
        tabIndex={0}
        aria-label="Selected time"
        aria-valuemin={domain.start}
        aria-valuemax={domain.end}
        aria-valuenow={selected.minutes}
        aria-valuetext={formatMinutes(selected.minutes)}
        onKeyDown={onHandleKeyDown}
        className={`${HANDLE_CLASS} cursor-grab`}
      >
        {/* Pinned beneath the dial, pointing up at its centre — the centre tick
            is the selected reference time. */}
        <ArrowUpIcon
          weight="bold"
          aria-hidden
          className="h-4 w-4 shrink-0"
          color={BERRY}
        />
      </span>
    </div>
  );
}
