/** @jsxImportSource react */
import { useEffect, useState, type ComponentType } from "react";

/**
 * Exhibit scaffolding, not lifted code — the React twin of this playground's
 * `rosm/DeferredRunMap.svelte`, and it exists for the same two reasons.
 *
 * The first is weight. The guide is the last exhibit on the page and the
 * heaviest thing on the site by an order of magnitude: MapLibre is ~1 MB
 * minified (several times that unminified in dev), and behind it sit a 98 KB
 * basemap style, framer-motion and thirty cafés' logos. Hydrating that island on
 * page load — which is what `client:only` does, gating on nothing — spends the
 * reader's first seconds on something below the fold.
 *
 * The second is the clock. The guide opens on the current time in DC, and this
 * site is statically built, so anything server-rendered inside it would carry
 * whichever day and hour the deploy happened at into the HTML and then disagree
 * with itself on hydration. This wrapper renders no time at all: an empty box on
 * the server, and the guide only after mount.
 *
 * Which is what lets the island be `client:visible` rather than `client:only`.
 * The box below is what Astro's IntersectionObserver watches, and it is
 * server-rendered and sized (see `.cafe-guide-demo` in ux-playground.astro) —
 * a component that renders to nothing gives its `<astro-island>` no area, and a
 * zero-area target is never reported as intersecting, so the island would sit
 * there waiting to become visible forever.
 */
export default function DeferredCafeGuide() {
  const [Guide, setGuide] = useState<ComponentType | null>(null);

  // An effect rather than a bare import so a teardown mid-flight is
  // expressible: this is a network fetch of a megabyte, and a reader who
  // scrolls past and navigates away before it lands should not have it
  // assigned into a component that is gone.
  useEffect(() => {
    let live = true;
    import("./DemoCafeGuide").then((m) => {
      if (live) setGuide(() => m.default);
    });
    return () => {
      live = false;
    };
  }, []);

  return <div className="h-full w-full">{Guide ? <Guide /> : null}</div>;
}
