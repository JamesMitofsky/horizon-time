import { CATEGORY_COLORS, DEFAULT_CATEGORY_COLOR } from "@/lib/category-colors";
import { RESTRICTED } from "@/lib/island-state/printers.svelte";
import { svgImage, type ImageSpec } from "@/lib/map";

// ── Shared SVG badge builders ────────────────────────────────────────────────────
// These produce standalone SVG strings that <MapImages images={...}> registers
// as GPU sprites for symbol layers — one image per icon variant.

const SHADOW_DEFS =
  '<defs><filter id="pin-shadow" x="-40%" y="-40%" width="180%" height="180%"><feDropShadow dx="0" dy="1" stdDeviation="1.5" flood-color="#000" flood-opacity="0.3"/></filter></defs>';

/**
 * Empty margin left around the artwork on every badge.
 *
 * A sprite's canvas clips hard at its edge, and the shadow above reaches about
 * `dy + 3 × stdDeviation` — 5.5px — past the shape it falls from. Artwork drawn
 * flush to the canvas edge therefore loses its shadow *and* has the outer half
 * of its own antialiased outline cut off with it, which is what a clipped pin
 * looks like on the map: a straight dark edge where a curve should be.
 */
export const SPRITE_PAD = 6;

/**
 * `icon-offset` for a padded sprite on an `icon-anchor: "bottom"` layer.
 *
 * The anchor puts the bottom of the *canvas* on the coordinate, and the padding
 * means the artwork now stops `SPRITE_PAD` short of that — so a pin would hover
 * above its own point. Pushing the icon back down by the same amount lands the
 * tip where it was. MapLibre multiplies `icon-offset` by `icon-size`, exactly as
 * it scales the sprite itself, so one constant holds at every zoom.
 */
export const SPRITE_OFFSET: [number, number] = [0, SPRITE_PAD];

// The pin outline, authored in a 24×32 box; `PIN_SCALE` is the size it is drawn
// at. Uniform, so no `preserveAspectRatio` games.
const PIN_PATH =
  "M12 0C5.4 0 0 5.4 0 12c0 8 12 20 12 20s12-12 12-20C24 5.4 18.6 0 12 0z";
const PIN_SCALE = 44 / 32;
export const PIN_W = 24 * PIN_SCALE;
export const PIN_H = 32 * PIN_SCALE;
/** Centre of the pin's head, in the drawn (post-scale) coordinates. */
const PIN_HEAD = 12 * PIN_SCALE;
const GLYPH_SIZE = 18;

// Circular badge with a centered glyph (bike parking, printers).
export function svgCircleBadge(
  size: number,
  bg: string,
  innerSvg: string,
  innerSize: number,
  opacity = 1,
): string {
  const canvas = size + SPRITE_PAD * 2;
  const inset = SPRITE_PAD + (size - innerSize) / 2;
  const centre = SPRITE_PAD + size / 2;
  const r = size / 2 - 1;
  return `<svg width="${canvas}" height="${canvas}" viewBox="0 0 ${canvas} ${canvas}" xmlns="http://www.w3.org/2000/svg">
    ${SHADOW_DEFS}
    <g opacity="${opacity}">
      <circle cx="${centre}" cy="${centre}" r="${r}" fill="${bg}" filter="url(#pin-shadow)"/>
      <g transform="translate(${inset},${inset})">${innerSvg}</g>
    </g>
  </svg>`;
}

// ── Favorite-places category glyphs ───────────────────────────────────────────────
// White lucide-style glyphs (18px). Category color carries most of the meaning;
// glyphs group several related categories.

const glyph = (paths: string) =>
  `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

const GLYPH_COFFEE = glyph(
  '<path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/><line x1="6" x2="6" y1="2" y2="4"/><line x1="10" x2="10" y1="2" y2="4"/><line x1="14" x2="14" y1="2" y2="4"/>',
);
const GLYPH_UTENSILS = glyph(
  '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>',
);
const GLYPH_WINE = glyph(
  '<path d="M8 22h8"/><path d="M7 10h10"/><path d="M12 15v7"/><path d="M12 15a5 5 0 0 0 5-5c0-2-.5-4-1-8H8c-.5 4-1 6-1 8a5 5 0 0 0 5 5Z"/>',
);
const GLYPH_BOOK = glyph(
  '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
);
const GLYPH_TREE = glyph(
  '<path d="M12 2a5 5 0 0 0-5 5c0 1.5.7 2.5 1 3H7a4 4 0 0 0 0 8h10a4 4 0 0 0 0-8h-1c.3-.5 1-1.5 1-3a5 5 0 0 0-5-5Z"/><path d="M12 22v-4"/>',
);
const GLYPH_COMPASS = glyph(
  '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
);
const GLYPH_PIN = glyph(
  '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
);

const CATEGORY_GLYPHS: Record<string, string> = {
  Bakery: GLYPH_PIN,
  Café: GLYPH_COFFEE,
  "Coffee Roaster": GLYPH_COFFEE,
  Restaurant: GLYPH_UTENSILS,
  Bar: GLYPH_WINE,
  Museum: GLYPH_BOOK,
  "Study space": GLYPH_BOOK,
  Library: GLYPH_BOOK,
  "Green space": GLYPH_TREE,
  "Site seeing": GLYPH_COMPASS,
  Run: GLYPH_PIN,
  Activity: GLYPH_PIN,
};

/**
 * The teardrop pin for a category, as inline SVG markup for a DOM marker.
 *
 * Unlike the badges above this is *not* a sprite, and deliberately carries no
 * drop-shadow filter: it is rendered into the page, where the shadow is a CSS
 * `drop-shadow()` on the element instead. That keeps the padding and the
 * unique-filter-id problems of an inlined `<filter>` out of the markup — a CSS
 * filter is not clipped by the element's box and needs no `id` to reference.
 */
export function categoryPinSvg(category: string): string {
  const innerSvg = CATEGORY_GLYPHS[category] ?? GLYPH_PIN;
  const color = CATEGORY_COLORS[category] ?? DEFAULT_CATEGORY_COLOR;
  const glyphInset = PIN_HEAD - GLYPH_SIZE / 2;
  return `<svg width="${PIN_W}" height="${PIN_H}" viewBox="0 0 ${PIN_W} ${PIN_H}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
    <g transform="scale(${PIN_SCALE})"><path d="${PIN_PATH}" fill="${color}"/></g>
    <g transform="translate(${glyphInset},${glyphInset})">${innerSvg}</g>
  </svg>`;
}

// ── GW printer building badges ────────────────────────────────────────────────
// Lives here rather than in the map island because the legend draws the same
// badge as the map does. Two copies of a colour rule are two things to keep in
// step, and the one that drifts is the legend — it is the copy nobody looks at
// while touching the map.

const PRINTER_COLORS = {
  iconColor: "#facc15",
  backgroundColor: "#1e3a8a",
  goldColor: "#eec700",
  // Restricted buildings drop out of GW's blue-and-gold entirely: grey plus a
  // heavier dim is the whole signal that you probably cannot walk in.
  restrictedColor: "#6b7280",
  restrictedIconColor: "#f3f4f6",
};

// Lucide building glyphs (stroke = colour).
const BUILDING_GLYPHS: Record<string, string> = {
  Libraries:
    '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  // Lucide `lock`. The buildings a general student is least likely to get into
  // are one category in the data, so one glyph covers them.
  "Law, Medicine, & Public Health":
    '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  // Closed book with text — a different book from the open one Libraries flies,
  // so the two never read as the same category at badge size.
  Academic:
    '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/><path d="M8 7h6"/><path d="M8 11h8"/>',
  "Residence Halls":
    '<path d="M2 4v16"/><path d="M2 8h18a2 2 0 0 1 2 2v10"/><path d="M2 17h20"/><path d="M6 8v9"/>',
  "Student Center":
    '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  default:
    '<path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/>',
};

export function buildingGlyph(
  category: string,
  color: string,
  size = 20,
): string {
  const paths = BUILDING_GLYPHS[category] ?? BUILDING_GLYPHS.default;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
}

/** Badge colours for a building category, and how far it is dimmed. */
export function printerCategoryStyle(category: string) {
  const isRestricted = RESTRICTED.includes(category);
  const isStudentCenter = category === "Student Center";
  if (isRestricted) {
    return {
      backgroundColor: PRINTER_COLORS.restrictedColor,
      iconColor: PRINTER_COLORS.restrictedIconColor,
      opacity: 0.5,
    };
  }
  return {
    backgroundColor: isStudentCenter
      ? PRINTER_COLORS.goldColor
      : PRINTER_COLORS.backgroundColor,
    iconColor: isStudentCenter
      ? PRINTER_COLORS.backgroundColor
      : PRINTER_COLORS.iconColor,
    opacity: 1,
  };
}

export function printerIconId(category: string): string {
  return `printer-${category}`;
}

/** The `<MapImages images={...}>` record for a set of building categories. */
export function printerImages(
  categories: Iterable<string>,
): Record<string, ImageSpec> {
  const images: Record<string, ImageSpec> = {};
  for (const category of categories) {
    const { backgroundColor, iconColor, opacity } =
      printerCategoryStyle(category);
    images[printerIconId(category)] = svgImage(
      svgCircleBadge(
        40,
        backgroundColor,
        buildingGlyph(category, iconColor, 20),
        20,
        opacity,
      ),
    );
  }
  return images;
}
