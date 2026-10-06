import { useCallback, useEffect, useRef, useState } from "react";
import type { MapEvent } from "react-map-gl/maplibre";

/**
 * Lifted from the coffee tracker
 * (packages/ui/src/components/map/useMapReadySignal.ts), unchanged. In the
 * tracker a `MapSurface` holds a pre-rendered frame until this fires; here the
 * map fades up from the basemap's own paper — the latch is the same either way.
 *
 * The one-shot "this map has painted" latch every map component reports through.
 *
 * `MapSurface` holds an opaque overlay until this fires, so what counts as ready
 * decides how long the user stares at a spinner. Two events race for it:
 *
 * - `load`, once the style is parsed and the first frame is drawn. The normal
 *   winner, and the earliest honest moment — hence the `isStyleLoaded()` guard,
 *   since `load` can fire with the style still resolving.
 * - `idle`, once every tile in view has loaded *and* rendered. Much later, and
 *   only the winner when `load` fired before the style settled.
 *
 * Plus a 4 s fallback, because a map that never satisfies either event (offline,
 * a tile host refusing connections) must still reveal itself rather than sit
 * behind a spinner forever. A stale basemap beats a permanent loading state.
 */

const READY_FALLBACK_MS = 4000;

export type MapReadyOptions = {
  /** Told once, on the first paint. */
  onReady?: () => void;
  /**
   * A ready state owned by the caller, which wins over the internal one. Lets a
   * parent that already tracks readiness (to drive a reveal, say) keep a single
   * source of truth rather than two that can disagree.
   */
  mapLoaded?: boolean;
  /** The map's own load work, run before the latch is considered. */
  onLoad?: (e: MapEvent) => void;
};

export function useMapReadySignal({
  onReady,
  mapLoaded,
  onLoad,
}: MapReadyOptions = {}) {
  const [internalReady, setInternalReady] = useState(false);
  const ready = mapLoaded ?? internalReady;
  const latchedRef = useRef(false);

  const markReady = useCallback(() => {
    if (latchedRef.current) return;
    latchedRef.current = true;
    // One frame of slack: `load` fires *before* the browser has composited that
    // first frame, so revealing synchronously can cross-fade to a blank canvas.
    requestAnimationFrame(() => {
      setInternalReady(true);
      onReady?.();
    });
  }, [onReady]);

  useEffect(() => {
    const fallback = setTimeout(markReady, READY_FALLBACK_MS);
    return () => clearTimeout(fallback);
  }, [markReady]);

  // Kept in a ref so the handlers below stay referentially stable — they are
  // spread onto <Map>, which re-subscribes whenever they change identity.
  const onLoadRef = useRef(onLoad);
  useEffect(() => {
    onLoadRef.current = onLoad;
  });

  const handleLoad = useCallback(
    (e: MapEvent) => {
      onLoadRef.current?.(e);
      if (e.target.isStyleLoaded()) markReady();
    },
    [markReady],
  );

  return {
    ready,
    /** Spread onto `<Map>`; do not also pass your own `onLoad`. */
    readyHandlers: { onLoad: handleLoad, onIdle: markReady },
  };
}
