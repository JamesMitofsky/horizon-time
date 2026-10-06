/** @jsxImportSource react */
import { useCallback } from "react";
import { MapTrifoldIcon } from "@phosphor-icons/react";
import { CafeMapCanvas } from "./CafeMapCanvas";
import { CafeMapPopup } from "./CafeMapPopup";
import { directionsUrl } from "./cafe-links";
import { GuidePin } from "./GuidePin";
import { GuidePopupBody } from "./GuidePopupBody";
import { BERRY } from "./map-palette";
import { ensureMaplibreCss } from "./maplibre-css";
import type { GuideMapView } from "./map-view";
import type { Selected } from "./time-selection";
import type { Cafe } from "./types";

/**
 * Lifted from the coffee tracker
 * (packages/ui/src/components/cafe-map/CafeMap.tsx).
 *
 * The city guide's café map: `CafeMapCanvas` with the guide's pin and the
 * guide's popup body, and nothing else. Everything that is simply "a café map" —
 * the camera, the basemap, the interaction handlers, the controls, the
 * marker/popup stacking bands — lives in the canvas.
 *
 * The popup body itself moved out to ./GuidePopupBody, where it is already
 * serving the exhibit above this one; in the tracker it sits in this file
 * because the map is the only thing that mounts it.
 *
 * The actions row lost its info button, which opened the app's review drawer —
 * that drawer is the rest of the app. The directions link is a URL and works
 * from anywhere, so it came.
 *
 * This module only ever evaluates in the browser (the exhibit reaches it through
 * a dynamic import), so the stylesheet can be attached the moment the chunk
 * lands — well before MapLibre builds any DOM to style.
 */
ensureMaplibreCss();

export type CafeMapProps = {
  cafes: Cafe[];
  /** The map's fixed camera. See ./map-view. */
  mapView: GuideMapView;
  // The day + minute the hour slider points at (equals real time while live).
  // Pins and the popup read open/wifi status from this so they track the slider
  // exactly.
  selected: Selected;
  // Cafes matching every active map modifier (open and/or has-wifi at the
  // selected time). When a modifier is on, anything not in this set is dimmed.
  highlightedPlaceIds: Set<string>;
  dimUnhighlighted: boolean;
  onReady?: () => void;
};

export default function CafeMap({
  cafes,
  mapView,
  selected,
  highlightedPlaceIds,
  dimUnhighlighted,
  onReady,
}: CafeMapProps) {
  // Dimming reads the slider's selected time via highlightedPlaceIds, so pins
  // and the popup stay in sync.
  const isDimmed = useCallback(
    (cafe: Cafe) => dimUnhighlighted && !highlightedPlaceIds.has(cafe.place_id),
    [dimUnhighlighted, highlightedPlaceIds],
  );

  const renderPin = useCallback(
    (cafe: Cafe) => <GuidePin cafe={cafe} now={selected} />,
    [selected],
  );

  const renderPopup = useCallback(
    (cafe: Cafe) => (
      <CafeMapPopup
        cafe={cafe}
        actions={
          <a
            href={directionsUrl(cafe)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Directions to ${cafe.name}`}
            className="ml-auto inline-flex items-center gap-1 text-xs font-semibold no-underline"
            style={{ color: BERRY }}
          >
            <MapTrifoldIcon weight="duotone" size={20} />
            Go
          </a>
        }
      >
        <GuidePopupBody cafe={cafe} now={selected} />
      </CafeMapPopup>
    ),
    [selected],
  );

  return (
    <CafeMapCanvas
      cafes={cafes}
      mapView={mapView}
      isDimmed={isDimmed}
      renderPin={renderPin}
      renderPopup={renderPopup}
      onReady={onReady}
    />
  );
}
