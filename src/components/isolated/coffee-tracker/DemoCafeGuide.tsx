/** @jsxImportSource react */
import { Suspense, lazy, useCallback, useMemo, useState } from "react";
import { dcCafes } from "./cafes";
import { isCafeOpenAt } from "./cafe-status";
import { guideMapView } from "./map-view";
import { TimeScrubber } from "./TimeScrubber";
import { useSelectedTime } from "./useSelectedTime";

/**
 * The café guide exhibit: the tracker's map of DC coffee shops with the hour
 * dial that drives it.
 *
 * This stands in for two files there — `CafeGuide` and `CafeGuideContent`
 * (packages/ui/src/components/cafe-map/) — and keeps the part of them that is
 * the idea: one `Selected` time, owned here, read by the pins and by the popup,
 * written by the scrubber. Drag the dial and every café that has shut by that
 * hour fades out; the ring around each pin says how long the ones that are open
 * have left.
 *
 * What those files had that this does not is the surface around that idea: the
 * grouped-hours list under the map, the review sheet a pin's info button opens,
 * the roaster and wifi filter chips, and the city header — each of which is
 * another screen of the app rather than another part of the control. Where the
 * tracker's guide leaves both "dim closed" and the closing-soon filter as user
 * toggles, dimming is simply on here: it is the thing the dial *does*, and an
 * exhibit that opens with it switched off is an exhibit of a map.
 *
 * `CafeMapSection`'s job — the scrubber sits directly under the map, at the same
 * distance, on every surface — is the `mt-4` below. It was a component in the
 * tracker because three surfaces had to agree on it; one surface does not need a
 * component to agree with itself.
 */

/** The guide this map belongs to is DC's, so its clock is DC's. */
const TIME_ZONE = "America/New_York";

/**
 * The camera, solved once at module scope from the full café list.
 *
 * In the tracker this is a build-time value the page passes down as a prop, so
 * the browser never solves it and the pre-rendered first frame can be drawn
 * against it. Neither of those applies to a snippet with no build step of its
 * own, but the other reason holds: it is a pure function of data that does not
 * change, so solving it per render — as the tracker's guide once did, on every
 * render of the loading placeholder — is work with a knowable answer.
 */
const MAP_VIEW = guideMapView(dcCafes);

/**
 * The map, behind a dynamic import, so MapLibre is not in the chunk this island
 * hydrates with.
 *
 * The tracker's `createMapLoader` does more (an engine preload, a tile-CDN
 * preconnect, a pre-rendered first frame and the browser-only gate that keeps
 * maplibre from being *evaluated* during a server render). Astro's `client:only`
 * covers the gate, and the frame needs a build step; what is left is the split
 * itself — and the reason for it is unchanged. The dial below is drawn and
 * scrubbing before the engine's ~1 MB has landed.
 */
const CafeMap = lazy(() => import("./CafeMap"));

/** The basemap's paper — the `background` layer of ./basemap-style.generated. */
const BASEMAP_PAPER = "#fbf8f3";

export default function DemoCafeGuide() {
  // Opens on DC's current day and time, and follows the clock until the
  // scrubber turns `live` off.
  const [selected, setSelected] = useSelectedTime(TIME_ZONE);
  const [mapReady, setMapReady] = useState(false);
  const handleReady = useCallback(() => setMapReady(true), []);

  // "Dim closed" is a map modifier, not a remover: a café stays on the map but
  // greys out unless it is open at the selected time. Removing a closed café
  // outright is confusing — you can't see it's there but unavailable — so we dim
  // instead.
  const highlightedPlaceIds = useMemo(() => {
    const set = new Set<string>();
    for (const c of dcCafes) {
      if (!isCafeOpenAt(c, selected)) continue;
      set.add(c.place_id);
    }
    return set;
  }, [selected]);

  return (
    <div className="flex flex-col">
      {/* The paper under the canvas is the basemap's own, so the box is never
          empty-looking while the engine loads and the map does not appear to
          arrive on a different surface than it draws on. */}
      <div
        className="relative w-full overflow-hidden rounded-xl"
        // The box, stated here rather than taken from the page, because the
        // opening zoom is solved against exactly these numbers — see
        // `MAP_FRAME` in ./map-view, which must move with them.
        // The exhibit as a whole is capped at 60vh by the page, and the dial
        // below is a fixed 8.5rem of that (gap included), so what is left for
        // the map is `60vh - 8.5rem` — up to the 34rem it wanted anyway, which
        // only binds on a viewport over ~1130px tall.
        style={{
          background: BASEMAP_PAPER,
          height: "min(34rem, 60vh - 8.5rem)",
        }}
      >
        <div
          className="h-full w-full transition-opacity duration-300"
          style={{ opacity: mapReady ? 1 : 0 }}
        >
          <Suspense fallback={null}>
            <CafeMap
              cafes={dcCafes}
              mapView={MAP_VIEW}
              selected={selected}
              highlightedPlaceIds={highlightedPlaceIds}
              dimUnhighlighted
              onReady={handleReady}
            />
          </Suspense>
        </div>
      </div>

      <div className="mt-4">
        <TimeScrubber
          cafes={dcCafes}
          timeZone={TIME_ZONE}
          selected={selected}
          onChange={setSelected}
        />
      </div>
    </div>
  );
}
