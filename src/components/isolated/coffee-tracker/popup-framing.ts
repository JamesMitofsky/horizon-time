import { useCallback, useEffect, useRef, useState } from "react";
import type { MapRef } from "react-map-gl/maplibre";

/**
 * Lifted from the coffee tracker (packages/ui/src/lib/popup-framing.ts),
 * unchanged.
 *
 * A MapLibre popup anchored "bottom" hangs *above* its marker, so centering the
 * map on the marker's coordinate leaves the popup drifting into the top half of
 * the frame — often clipped. These helpers center the marker + popup as one
 * visual group instead: the map pans down by half the group's height so the
 * combination sits in the middle of the viewport.
 */

export type PopupFrameInput = {
  /** Map container height in CSS pixels. */
  containerHeight: number;
  /** Full popup element height (content + tip) in CSS pixels. */
  popupHeight: number;
  /** Gap between the marker's anchor point and the popup's bottom edge. */
  popupOffset: number;
  /** Marker height in CSS pixels. Markers are anchored at their center. */
  markerHeight: number;
  /** Minimum gap kept between the group and the container edges. */
  padding: number;
};

/**
 * Vertical pixel offset to hand MapLibre's `easeTo({ offset })` so the marker's
 * coordinate lands where the marker + popup group is vertically centered.
 *
 * Positive values push the marker below the container center, which is the
 * normal case — the popup occupies the space above it.
 */
export function popupFrameOffsetY({
  containerHeight,
  popupHeight,
  popupOffset,
  markerHeight,
  padding,
}: PopupFrameInput): number {
  const centerY = containerHeight / 2;
  const markerHalf = markerHeight / 2;
  // Group spans from the popup's top edge down to the marker's bottom edge,
  // both measured relative to the marker's anchor point.
  const topFromAnchor = popupOffset + popupHeight;
  const ideal = (topFromAnchor - markerHalf) / 2;

  // When the group is taller than the viewport it cannot be centered without
  // clipping the popup's top — pin the popup below the top edge instead and let
  // the marker slide off the bottom, since the popup carries the information.
  const minOffset = padding + topFromAnchor - centerY;

  return Math.max(ideal, minOffset);
}

/** How long after a popup opens its height is still allowed to re-frame the map. */
const SETTLE_MS = 600;

export type PopupFrameOptions = {
  mapRef: React.RefObject<MapRef | null>;
  /** The popup's coordinate — null while no popup is open. */
  target: { lng: number; lat: number } | null;
  /** Identity of the open popup; a change re-frames even at an equal size. */
  popupKey: string | null;
  /** Must match the `offset` passed to the <Popup>. */
  popupOffset: number;
  /** Rendered marker height; markers are anchored at their center. */
  markerHeight: number;
  padding?: number;
  durationMs?: number;
  /** Gate on the map's load state — easeTo before load is dropped. */
  enabled?: boolean;
};

/**
 * Pans the map so an open popup and its marker are centered together.
 *
 * Returns a ref callback to attach to any element inside the popup; the popup's
 * own height is read from its root, and re-read on resize (the hours strip and
 * logo settle a frame or two after mount).
 */
export function usePopupFraming({
  mapRef,
  target,
  popupKey,
  popupOffset,
  markerHeight,
  padding = 12,
  durationMs = 450,
  enabled = true,
}: PopupFrameOptions) {
  const [popupRoot, setPopupRoot] = useState<HTMLElement | null>(null);
  // Re-framing on every resize tick would fight a user who pans with the popup
  // open, so a settled height only ever frames once.
  const framedRef = useRef<{ key: string | null; height: number } | null>(null);

  const attachRef = useCallback((node: HTMLElement | null) => {
    setPopupRoot(
      node
        ? ((node.closest(".maplibregl-popup") as HTMLElement | null) ?? node)
        : null,
    );
  }, []);

  // Read through primitives so a fresh `target` object identity on every render
  // doesn't re-run the effect.
  const lng = target?.lng ?? null;
  const lat = target?.lat ?? null;

  useEffect(() => {
    if (!popupRoot || lng == null || lat == null || !enabled) return;

    const frame = () => {
      const map = mapRef.current;
      const container = map?.getContainer();
      if (!map || !container) return;

      const popupHeight = popupRoot.offsetHeight;
      const containerHeight = container.clientHeight;
      if (!popupHeight || !containerHeight) return;

      const already = framedRef.current;
      if (already && already.key === popupKey && already.height === popupHeight)
        return;
      framedRef.current = { key: popupKey, height: popupHeight };

      map.easeTo({
        center: [lng, lat],
        offset: [
          0,
          popupFrameOffsetY({
            containerHeight,
            popupHeight,
            popupOffset,
            markerHeight,
            padding,
          }),
        ],
        duration: durationMs,
      });
    };

    frame();
    // The popup's own content settles over the first frames (logo, hours strip),
    // so keep measuring briefly — then stop. Past that window any resize is
    // someone else's business, and re-framing would yank a map the user has
    // since panned, zoomed, or reset.
    const observer = new ResizeObserver(frame);
    observer.observe(popupRoot);
    const stopObserving = setTimeout(() => observer.disconnect(), SETTLE_MS);
    return () => {
      clearTimeout(stopObserving);
      observer.disconnect();
    };
  }, [
    popupRoot,
    popupKey,
    lng,
    lat,
    popupOffset,
    markerHeight,
    padding,
    durationMs,
    enabled,
    mapRef,
  ]);

  useEffect(() => {
    if (!popupKey) framedRef.current = null;
  }, [popupKey]);

  return attachRef;
}
