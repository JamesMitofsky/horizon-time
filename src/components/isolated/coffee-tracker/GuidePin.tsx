/** @jsxImportSource react */
import { LogoPin, pinRing } from "./CafePin";
import type { Cafe, TimePoint } from "./types";

/**
 * Lifted from the coffee tracker
 * (packages/ui/src/components/cafe-map/GuidePin.tsx), unchanged.
 *
 * The guide's pin: the café's logo, ringed by how much time it has left at the
 * selected moment.
 */
export function GuidePin({ cafe, now }: { cafe: Cafe; now: TimePoint }) {
  return (
    <LogoPin src={cafe.logo.src} ring={pinRing(cafe, now)} bg={cafe.bg_color} />
  );
}
