/**
 * Lifted from the coffee tracker
 * (packages/ui/src/components/cafe-map/map-palette.ts).
 *
 * One thing happened on the way over.
 *
 * Every value the original left as a CSS custom property is a
 * literal here. In the tracker the popup renders inside its zine theme, so JSX
 * inline styles could read `var(--color-ink)`, `var(--color-sea-600)`,
 * `var(--color-paper)`, `var(--color-berry-600)` and the Tailwind token classes
 * `text-foreground` / `text-foreground-secondary` straight off the app's
 * `@theme`. This site has none of those names, and the two it does have —
 * `foreground` in shadcn's palette — invert under dark mode, over a popup whose
 * paper is white in both. So the four tokens the popup used are pinned to the
 * values they resolve to in the tracker's light theme, below the chip block.
 */

// ─── Marker pins ───

/** User-location dot — blue (the info/link role). */
export const USER_PIN = "#2563eb";
/** Pin strokes, center dots, and logo-badge fills — paper, not pure white. */
export const PIN_SURFACE = "#fffdf8";
/** Ring for cafes closing soon (<2h left) — yellow attention outline. */
export const CLOSING_SOON_RING = "#e0a80f";
/** Ring for cafes open with plenty of time (>=2h left) — green status outline. */
export const PLENTY_TIME_RING = "#55743f";

/**
 * Opacity of a dimmed pin — visible but clearly not a match.
 *
 * Here rather than beside the pin components because in the tracker both café
 * maps fade pins against the time scrubber, and the ratings map has no reason to
 * import a module of pin components to learn one number.
 */
export const DIM_OPACITY = 0.3;

// ─── Status chips (map popup) ───
// Semantic green/red kept, but tinted toward the zine positive/destructive
// tokens rather than the old saturated pairs.

/** Open-now pill: positive-tinted wash, darker positive text, `--color-positive` icon. */
export const OPEN_CHIP = {
  bg: "#e2ead8",
  text: "#3f5a2e",
  icon: "#55743f",
} as const;
/** Closed pill: destructive-tinted wash, darker red text, `--destructive` icon. */
export const CLOSED_CHIP = {
  bg: "#f2dcd8",
  text: "#9c342c",
  icon: "#c43232",
} as const;
/** Wifi-on pill: light-blue wash, deep-blue text, mid-blue icon. */
export const WIFI_CHIP = {
  bg: "#dce6f2",
  text: "#34506e",
  icon: "#4a6b96",
} as const;
/** Wifi-off pill: ink-tinted neutrals in place of the old flat grays. */
export const WIFI_OFF_CHIP = {
  bg: "#e7e9ed",
  text: "#4a5468",
  icon: "#5c6779",
} as const;

// ─── Popup body + HoursMini bars ───

/** Secondary popup text — ink-leaning gray (matches `--color-foreground-secondary`). */
export const MUTED_TEXT = "#4a5468";
/** Empty rail behind an HoursMini bar — beige-tinted. */
export const HOURS_TRACK = "#e8dfcc";

// ─── Tracker theme tokens, resolved (see the header) ───

/** `--color-ink`: the popup's foreground, and the HoursMini day labels. */
export const INK = "#333d4f";
/** `--color-paper`: the card base, and the clock times printed inside a bar. */
export const PAPER = "#ffffff";
/** `--color-sea-600`, the scale-strong role: the filled part of an hours bar. */
export const HOURS_BAR = "#96601a";
/** `--color-berry-600`, the zine primary: the popup's one link. */
export const BERRY = "#a8481c";
