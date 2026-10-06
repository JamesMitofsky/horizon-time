/** @jsxImportSource react */
// Lifted from the coffee tracker
// (packages/ui/src/components/cafe-map/CafeMapPopup.tsx), verbatim but for its
// two token classes: `text-foreground` and `text-foreground-secondary` name
// colors in the tracker's theme that this site does not have, and the one name
// it does have inverts under dark mode, over a popup whose paper is white in
// both. They resolve to literals from ./map-palette instead.
import type { CSSProperties, ReactNode } from "react";
import type { Cafe } from "./types";
import { INK, MUTED_TEXT } from "./map-palette";

/**
 * The shell every café-map popup renders inside: which café this is, then
 * whatever the surface has to say about it, then its actions.
 *
 * The two popups it replaces agreed on nothing but their subject — one was
 * inline-styled with a `minWidth`, the other Tailwind with a `min-w-44` and an
 * extra CSS class (`.rated-cafe-popup`) carried in both apps' stylesheets to
 * undo the paragraph margins that arrangement introduced. Neither was a
 * decision; they were two people writing the same box twice.
 *
 * The header is the whole of what is fixed. Everything under it is a slot,
 * because the surfaces genuinely differ there: the guide shows open/wifi state
 * and today's hours, a ratings map shows the rubric breakdown, and a future
 * surface will show something else again.
 */
export function CafeMapPopup({
  cafe,
  children,
  actions,
}: {
  cafe: Cafe;
  /** The surface's own body — chips, hours, a score breakdown. */
  children?: ReactNode;
  /**
   * The footer row. Rendered only when given, so a read-only popup (the public
   * shared-ratings map) ends at its body rather than at an empty rule.
   */
  actions?: ReactNode;
}) {
  return (
    // min-w-48: wide enough that a short café name does not produce a popup
    // narrower than its own tail. Splitting the difference between the guide's
    // 200px and the ratings map's 11rem, both of which were eyeballed.
    <div
      className="flex min-w-48 flex-col gap-2 leading-snug"
      style={{ color: INK }}
    >
      <div className="flex flex-col gap-0.5">
        <p className="m-0 text-sm font-semibold">{cafe.name}</p>
        {/* Shown on every surface now. The guide omitted it, which on a brand
            with several locations left its pins captioned identically — the one
            case the field exists for. */}
        {cafe.differentiatingLabelWhenMultipleCafes && (
          <p className="m-0 text-xs" style={{ color: MUTED_TEXT }}>
            {cafe.differentiatingLabelWhenMultipleCafes}
          </p>
        )}
      </div>
      {children}
      {actions ? (
        <div className="flex flex-wrap items-center gap-3">{actions}</div>
      ) : null}
    </div>
  );
}

/**
 * maplibre's own popup chrome, plus the app's overrides of it (the 12px radius,
 * the roomier padding, the heavier shadow, all from
 * `.maplibregl-popup-content` in apps/app/src/globals.css).
 *
 * Written out here because the stylesheet it lives in arrives with maplibre and
 * no map came over — but the card and its shadow are as much the popup as its
 * contents are.
 *
 * Dropped from the chrome on the way: the tail, a CSS triangle maplibre draws
 * under an `anchor="bottom"` popup to point at the pin it belongs to — with no
 * pin under it, it pointed at nothing. With it went the reversed column that
 * existed only to place it. Also gone: the absolute positioning,
 * `pointer-events` and `will-change`, which are about a popup tracking a moving
 * map; the z-index bands, which order popups against markers and controls that
 * aren't here; and the close button, whose job was to dismiss a popup that a
 * click anywhere else on the map would also dismiss.
 */
export const POPUP_CHROME = {
  frame: {
    display: "flex",
    width: "max-content",
  } satisfies CSSProperties,
  content: {
    background: "#fff",
    borderRadius: 12,
    padding: "12px 14px",
    boxShadow: "0 4px 16px rgb(0 0 0 / 0.18)",
    position: "relative",
  } satisfies CSSProperties,
};
