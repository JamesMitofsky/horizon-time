/** @jsxImportSource react */
import { Suspense, lazy, useEffect, useState } from "react";
import { TimeRulerStatic } from "./TimeRulerStatic";
import type { Selected, TimeDomain, SelectedSetter } from "./time-selection";

/**
 * Lifted from the coffee tracker
 * (packages/ui/src/components/cafe-map/TimeRulerLazy.tsx), unchanged.
 *
 * The scrub dial: visible immediately, draggable a moment later.
 *
 * What gets deferred here is the *interaction*, not the timeline. The dial is
 * drawn from the first paint by `TimeRulerStatic` — every tick, every label, in
 * the right place — and `TimeRuler` swaps in behind it once framer-motion has
 * loaded, adding drag, momentum, wheel scrub and the glide springs. Both render
 * their geometry from `time-ruler-shared`, so the swap moves nothing on screen.
 *
 * The split is worth it because framer is what the dial costs: `LazyMotion`
 * already defers the *features* (`domMax`), but `m`, `useMotionValue` and
 * `animate` are the library's core and were imported statically — ~23.5 KB
 * gzipped sitting in the island's eager chunk, for a control on a page whose
 * heaviest thing is a map.
 *
 * The idle gate is a second, separate thing, and it matters as much as the
 * split: `lazy()` on its own would start that chunk downloading during
 * hydration, competing with the ~1 MB engine for the connection at exactly the
 * moment the map is the only thing anyone is waiting for.
 * `requestIdleCallback` is the one signal meaning "the main thread is not busy"
 * that does not require this component to know anything about the map — it
 * cannot fire while MapLibre is parsing, which is the window being avoided. The
 * timeout is the backstop for a tab that never goes idle; the drag must still
 * arrive, just last.
 */
const TimeRuler = lazy(() =>
  import("./TimeRuler").then((m) => ({ default: m.TimeRuler })),
);

/** How long to wait for an idle moment before loading the dial regardless. */
const IDLE_TIMEOUT_MS = 3000;

type IdleWindow = typeof window & {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

export function TimeRulerLazy(props: {
  domain: TimeDomain;
  selected: Selected;
  onChange: SelectedSetter;
  className?: string;
}) {
  // False through the first render, so what appears first is the static dial and
  // there is nothing to reconcile.
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    const w = window as IdleWindow;
    if (w.requestIdleCallback) {
      const handle = w.requestIdleCallback(() => setArmed(true), {
        timeout: IDLE_TIMEOUT_MS,
      });
      return () => w.cancelIdleCallback?.(handle);
    }
    // Safari has no requestIdleCallback. A plain timer is the honest fallback:
    // it cannot tell whether the thread is busy, so it just waits long enough
    // that the engine has had the connection to itself first.
    const timer = window.setTimeout(() => setArmed(true), 1200);
    return () => clearTimeout(timer);
  }, []);

  // The static dial is both the pre-idle render and the Suspense fallback, so
  // there is never a frame without a timeline — only frames where it does not
  // yet respond to a drag.
  if (!armed) return <TimeRulerStatic {...props} />;

  return (
    <Suspense fallback={<TimeRulerStatic {...props} />}>
      <TimeRuler {...props} />
    </Suspense>
  );
}
