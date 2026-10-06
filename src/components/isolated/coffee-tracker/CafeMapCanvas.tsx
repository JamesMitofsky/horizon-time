/** @jsxImportSource react */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Map, { Marker, Popup, type MapRef } from "react-map-gl/maplibre";
import {
  ArrowsInIcon,
  ArrowsOutIcon,
  StorefrontIcon,
} from "@phosphor-icons/react";
import { CITY_BASEMAP_STYLE, CITY_BASEMAP_ZOOM_FLOOR } from "./basemap-style";
import { PIN_SIZE, pinZIndex as defaultPinZIndex } from "./CafePin";
import { BERRY, DIM_OPACITY, PIN_SURFACE } from "./map-palette";
import type { GuideMapView } from "./map-view";
import { usePopupFraming } from "./popup-framing";
import { useMapReadySignal } from "./useMapReadySignal";
import type { Cafe } from "./types";

/**
 * Lifted from the coffee tracker
 * (packages/ui/src/components/cafe-map/CafeMapCanvas.tsx).
 *
 * The café map every café surface renders — in the tracker, the city guide, My
 * Café Ratings and a shared ratings page. Everything those three do the same way
 * lives here, and the parts that genuinely differ arrive as slots: what a pin
 * looks like, what is inside a popup, and which cafés are dimmed.
 *
 * Deliberately not a slot: the basemap style, the zoom floor, the interaction
 * handlers, the marker/popup/control stacking bands. Those are what "a café map"
 * means, and each one is a place the copies this file replaced had drifted.
 *
 * Two features did not come over, both because they need a host the exhibit does
 * not have. Geolocation — the crosshair button, the blue "you are here" dot and
 * the saved permission — is gone with the preferences store it wrote to; asking
 * a reader for their location to demonstrate a café guide in DC is not a trade
 * worth making. And `transformRequest`, which served the opening view's tiles
 * from the app's own origin because a `<head>` preload had already put them in
 * the HTTP cache, is gone with that preload: with nothing warmed, rewriting the
 * URL would only point the first tiles at an origin that does not serve them.
 */

/**
 * Gap between a pin's anchor and the popup's tail.
 *
 * One number for every surface, which it can be now that every pin is
 * `PIN_SIZE`. The popup-framing hook reads both, so a surface with its own
 * offset would frame its popups slightly wrong rather than obviously wrong.
 */
const CAFE_POPUP_OFFSET = 22;

/**
 * The map's own chrome: a small paper tile, sized for a thumb.
 *
 * `z-[3000]` on the column that holds these clears the popup band, which in turn
 * clears the marker bands. A popup opened in the top-right corner used to cover
 * the controls outright — including the way out of fullscreen.
 */
const MAP_CONTROL_CLASS =
  "cursor-pointer rounded-xs border border-black/10 p-1.5 shadow-sm transition hover:brightness-95";

/**
 * Whether this browser can put an *element* into fullscreen.
 *
 * iOS Safari cannot. It ships the Fullscreen API for `<video>` and nothing else,
 * so on an iPhone there is no `Element.prototype.requestFullscreen` at all — and
 * `document.fullscreenEnabled` is separately false inside an iframe that was not
 * granted the permission. Where the real thing is missing the button simply is
 * not drawn; a `position: fixed` overlay standing in for it is a hack with its
 * own failure modes, not a smaller version of the same feature.
 */
function supportsElementFullscreen() {
  return (
    typeof document !== "undefined" &&
    document.fullscreenEnabled === true &&
    typeof Element.prototype.requestFullscreen === "function"
  );
}

export type CafeMapCanvasProps = {
  cafes: Cafe[];
  /**
   * The fixed camera: the opening view and the zoom-out floor, both solved from
   * the café data (see ./map-view).
   *
   * Solved from the *full* café set, never a filtered subset — neither the view
   * nor the floor may move when a modifier hides some of them.
   */
  mapView: GuideMapView;
  /**
   * Which cafés recede. One predicate rather than a set, because the surfaces
   * arrive at the answer differently and neither shape is the map's business.
   */
  isDimmed?: (cafe: Cafe) => boolean;
  /** The marker's contents. `PIN_SIZE` wide, centred on the café. */
  renderPin: (cafe: Cafe) => ReactNode;
  /** The popup's contents — compose `CafeMapPopup` with the surface's own body. */
  renderPopup: (cafe: Cafe, close: () => void) => ReactNode;
  /**
   * Stacking band for a pin. Defaults to the guide's rule (dimmed pins below
   * lit ones); the tracker's ratings maps override it to also raise rated above
   * unrated.
   */
  pinZIndex?: (cafe: Cafe, dim: boolean) => number;
  /** Told once, when the map has painted its first frame. */
  onReady?: () => void;
};

export function CafeMapCanvas({
  cafes,
  mapView,
  isDimmed,
  renderPin,
  renderPopup,
  pinZIndex = defaultPinZIndex,
  onReady,
}: CafeMapCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapRef>(null);

  const { ready: isMapLoaded, readyHandlers } = useMapReadySignal({
    onReady,
    onLoad: (e) => {
      // Keep pinch-to-zoom, drop touch-rotate (2D map). The combined
      // touchZoomRotate handler must stay on, so peel off rotation here.
      e.target.touchZoomRotate.disableRotation();
      // The floor is the view that holds every café on the narrowest screen,
      // not the zoom this opened at. The opening zoom is deliberately tighter
      // than that, so pinning the floor to it would leave a café that starts
      // outside the frame reachable only by panning.
      e.target.setMinZoom(mapView.minZoom);
    },
  });

  // A fixed center + zoom, not a bounding box for MapLibre to fit at mount.
  // `fitBounds` measures the container and solves for the zoom, which is correct
  // but only knowable once the engine has parsed and laid out. Solving it from
  // the café data instead (see ./map-view) makes the opening view a constant.
  const initialView = useMemo(
    () => ({
      longitude: mapView.center[0],
      latitude: mapView.center[1],
      zoom: mapView.zoom,
    }),
    // Mount-only: MapLibre reads `initialViewState` once, and re-deriving it
    // would suggest otherwise.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // The café whose popup is open (state-driven: a single Popup is mounted at a
  // time, unlike Leaflet's one-<Popup>-per-marker model — fewer DOM nodes).
  // Held by id, not by object, so a surface that rebuilds its café list does not
  // keep a stale café open.
  const [popupCafeId, setPopupCafeId] = useState<string | null>(null);
  const popupCafe = popupCafeId
    ? (cafes.find((c) => c.place_id === popupCafeId) ?? null)
    : null;
  const closePopup = useCallback(() => setPopupCafeId(null), []);

  // Evaluated once, then retired for good if a request is ever refused — see
  // toggleFullscreen. A refusal is a standing policy (an embedded WebView, a
  // permissions-policy-restricted frame), not a transient failure, and a button
  // that does nothing is worse than no button.
  const [canFullscreen, setCanFullscreen] = useState(supportsElementFullscreen);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // The browser owns the state; this only mirrors it, so Escape and the
  // browser's own exit affordance stay in sync with our button. Compared against
  // our own element rather than read as a boolean — some other element being
  // fullscreen is not this map being fullscreen.
  useEffect(() => {
    const onChange = () =>
      setIsFullscreen(document.fullscreenElement === wrapperRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // MapLibre tracks window resizes on its own but not container-only ones, and
  // going fullscreen is exactly that: the window never changes, the box the
  // canvas lives in does. Nudged on the frame after the new box has been laid
  // out — a timeout would be guessing at when that is.
  useEffect(() => {
    if (!isMapLoaded) return;
    const frame = requestAnimationFrame(() => mapRef.current?.resize());
    return () => cancelAnimationFrame(frame);
  }, [isFullscreen, isMapLoaded]);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
      return;
    }
    wrapperRef.current
      ?.requestFullscreen()
      .catch(() => setCanFullscreen(false));
  }, []);

  // An open popup hangs above its pin, so centering on the pin alone leaves the
  // popup drifting up out of frame. Frame pin + popup as one group instead.
  const framePopupRef = usePopupFraming({
    mapRef,
    target: popupCafe ? { lng: popupCafe.lng, lat: popupCafe.lat } : null,
    popupKey: popupCafe?.place_id ?? null,
    popupOffset: CAFE_POPUP_OFFSET,
    markerHeight: PIN_SIZE,
    enabled: isMapLoaded,
  });

  return (
    // The element handed to requestFullscreen, and what the controls below
    // anchor to.
    <div ref={wrapperRef} className="relative h-full w-full">
      <Map
        ref={mapRef}
        initialViewState={initialView}
        mapStyle={CITY_BASEMAP_STYLE}
        // Not a preference — CITY_BASEMAP_STYLE has its world-scale label layers
        // trimmed out, so it is only correct above this zoom. onLoad raises the
        // floor to the café bounds' own floor, which is always higher.
        minZoom={CITY_BASEMAP_ZOOM_FLOOR}
        // Halved from MapLibre's 300 ms default: tiles cross-fade in, and the
        // fade is pure latency on the way to a readable map.
        fadeDuration={150}
        // 2D map: rotation/pitch add no value here and cost interaction clarity.
        // NOTE: touchZoomRotate must stay ENABLED — it drives pinch-to-zoom AND
        // touch-rotate as one handler. Disabling it kills mobile pinch-zoom. We
        // strip only the rotation half via disableRotation() in onLoad above.
        dragRotate={false}
        touchPitch={false}
        pitchWithRotate={false}
        // onLoad + onIdle come from useMapReadySignal, which folds this map's
        // own load work (disableRotation, the zoom floor) into the handler.
        {...readyHandlers}
        onClick={() => setPopupCafeId(null)}
        // dragstart only fires for an actual pointer-drag pan, never for our own
        // programmatic easeTo/flyTo calls — so this doesn't fight the
        // popup-framing pan or the reset-view button.
        onDragStart={() => setPopupCafeId(null)}
        style={{ width: "100%", height: "100%" }}
      >
        {cafes.map((cafe) => {
          const dim = isDimmed?.(cafe) ?? false;
          return (
            <Marker
              // place_id is the stable per-location identity here (the tracker
              // keys on its own row UUID, which did not come over). A
              // brand/index key would let React reassign one brand's marker to a
              // sibling on filter — pins jump.
              key={cafe.place_id}
              longitude={cafe.lng}
              latitude={cafe.lat}
              anchor="center"
              style={{ zIndex: pinZIndex(cafe, dim), cursor: "pointer" }}
              onClick={(e) => {
                e.originalEvent.stopPropagation();
                setPopupCafeId(cafe.place_id);
              }}
            >
              {/* Dim = modifier, not remover: a closed café stays visible and
                  stays tappable, just faded, with a fade (not snap) so crossing
                  a close time never reads as a flash in/out. The opacity lives
                  on this inner div, never on the Marker root — MapLibre rewrites
                  the root element's style.opacity after every move frame, which
                  wipes any React-applied value there. */}
              <div
                style={{
                  opacity: dim ? DIM_OPACITY : 1,
                  transition: "opacity 200ms ease",
                }}
              >
                {renderPin(cafe)}
              </div>
            </Marker>
          );
        })}

        {popupCafe && (
          <Popup
            longitude={popupCafe.lng}
            latitude={popupCafe.lat}
            anchor="bottom"
            offset={CAFE_POPUP_OFFSET}
            closeOnClick={false}
            onClose={closePopup}
          >
            <div ref={framePopupRef}>{renderPopup(popupCafe, closePopup)}</div>
          </Popup>
        )}
      </Map>

      {/* Every control in one column, top-right — MapLibre's own convention, and
          the only edge of a phone that is reliably reachable. Nothing anchors to
          the bottom edge, which on an iPhone is behind Safari's address bar. */}
      <div className="absolute top-2 right-2 z-[3000] flex flex-col gap-2">
        <button
          type="button"
          // Returns to the same fixed view the map opened on. easeTo, not flyTo:
          // flyTo arcs through a zoom-out/zoom-in swoop scaled to pan distance,
          // which reads as a jump toward the corner before snapping back.
          onClick={() =>
            mapRef.current?.easeTo({
              center: [initialView.longitude, initialView.latitude],
              zoom: initialView.zoom,
              duration: 1200,
            })
          }
          aria-label="Reset map view"
          title="Reset map view"
          className={MAP_CONTROL_CLASS}
          style={{ background: PIN_SURFACE, color: BERRY }}
        >
          <StorefrontIcon size={20} weight="fill" />
        </button>
        {canFullscreen && (
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
            title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
            className={MAP_CONTROL_CLASS}
            style={{ background: PIN_SURFACE, color: BERRY }}
          >
            {isFullscreen ? (
              <ArrowsInIcon size={20} />
            ) : (
              <ArrowsOutIcon size={20} />
            )}
          </button>
        )}
      </div>
    </div>
  );
}
