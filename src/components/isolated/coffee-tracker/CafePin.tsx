/** @jsxImportSource react */
import { intervalForDay, openBucket } from "./hours";
import {
  CLOSING_SOON_RING,
  PIN_SURFACE,
  PLENTY_TIME_RING,
} from "./map-palette";
import type { Cafe, TimePoint } from "./types";

/**
 * Lifted from the coffee tracker
 * (packages/ui/src/components/cafe-map/CafePin.tsx).
 *
 * The café pin, and the rules for how it looks — in the tracker, shared by the
 * live map's MapLibre markers and by the pins drawn over the loading
 * placeholder. Only the first of those came over, and the file is still free of
 * any MapLibre import, which is what made that sharing possible in the first
 * place.
 *
 * The `badge` slot went with the ratings maps that filled it, and `pinRing`
 * reads `cafe.hours` where the tracker reads `effectiveHours(cafe)` — see
 * ./cafe-status for the schedule that did not travel.
 */

/** Pin geometry. Popup framing sizes the marker + popup group against it. */
export const PIN_SIZE = 40;

/** Circular logo badge marker. Every brand has a logo, so this renders all pins. */
export function LogoPin({
  src,
  ring,
  bg = PIN_SURFACE,
}: {
  src: string;
  // Border color encodes status: time-left on the guide (yellow = closing soon,
  // green = plenty of time). null = no status border (rendered transparent so
  // pin sizing stays identical).
  ring: string | null;
  bg?: string;
}) {
  return (
    <div
      style={{
        position: "relative",
        boxSizing: "border-box",
        width: PIN_SIZE,
        height: PIN_SIZE,
        borderRadius: 9999,
        background: bg,
        border: `2px solid ${ring ?? "transparent"}`,
        boxShadow: "0 2px 6px rgba(0,0,0,0.3)",
      }}
    >
      {/* Inner circle owns the clip so the border layer never shares an edge
          with rasterized image pixels (iOS overflow+border-radius leak). */}
      <div
        style={{
          width: "100%",
          height: "100%",
          borderRadius: 9999,
          overflow: "hidden",
          padding: 4,
          boxSizing: "border-box",
        }}
      >
        <img
          src={src}
          alt=""
          style={{
            width: "100%",
            height: "100%",
            objectFit: "contain",
            display: "block",
            clipPath: "circle(50%)",
          }}
        />
      </div>
    </div>
  );
}

/**
 * The pin's ring colour at a given time: yellow when the café is closing soon,
 * green when it has plenty of time left, none when it is closed.
 *
 * Same time bucket the status predicates read, so the two never disagree.
 */
export function pinRing(cafe: Cafe, now: TimePoint): string | null {
  const bucket = openBucket(intervalForDay(cafe.hours, now.day), now.minutes);
  if (bucket === "closing-soon") return CLOSING_SOON_RING;
  if (bucket === "plenty") return PLENTY_TIME_RING;
  return null;
}

/**
 * Stacking band for a pin. Dimmed pins sit below lit ones.
 *
 * Bands must stay non-negative: on the live map the markers are DOM siblings of
 * the opaque map canvas, so a negative z-index paints a pin *behind* the map —
 * invisible and unclickable.
 */
export function pinZIndex(cafe: Cafe, dim: boolean): number {
  return (cafe.zIndex ?? 0) + (dim ? 0 : 1000);
}
