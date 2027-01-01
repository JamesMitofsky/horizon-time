/**
 * How the people in a call share the stage. Each gets a panel of their own,
 * painted with the sky over them now, their camera inset in it with the sky
 * round it and their band (name, city, Horizon Time) under it
 * (Tile.svelte). The panels fill the stage between them: two people split
 * it in halves, four in quarters.
 *
 * The panels are laid out in rows of equal height, each row splitting the
 * stage's width evenly between its panels, the counts as even as they can
 * be and the shorter rows first: five go 2 over 3, seven 2, 2, 3. The
 * number of rows is the one that makes the smallest picture on the stage
 * the largest, so a wide window puts two people side by side and a phone
 * held upright stacks them.
 */

/** A panel's margin of sky round its picture, in px: 6% of its shorter
    side, within these bounds. Tile.svelte draws the same in CSS (`--inset`,
    `PICTURE_INSET`), which this only needs to approximate: it decides the
    rows, not where anything is drawn. */
export const INSET_MIN = 12;
export const INSET_MAX = 40;
export const INSET_SHARE = 0.06;

/** The band under the picture, in px: room for its words at the call's
    type (styles.css's `call-type`, a size up from the site's), whose
    largest, Horizon Time, is `--text-sm` there (18 px). */
export const BAND_HEIGHT = 42;

/** A landscape camera's shape, which every picture is assumed to have when
    choosing the rows. */
const ASPECT = 16 / 9;

export function pictureInset(width: number, height: number) {
  return Math.min(
    INSET_MAX,
    Math.max(INSET_MIN, INSET_SHARE * Math.min(width, height)),
  );
}

/** How wide a picture of `aspect` is drawn in a panel `width` by `height`:
    as large as fits inside the inset with the band under it. */
export function pictureWidth(width: number, height: number, aspect = ASPECT) {
  const inset = pictureInset(width, height);
  return Math.max(
    0,
    Math.min(width - 2 * inset, aspect * (height - 2 * inset - BAND_HEIGHT)),
  );
}

/** `count` split into `rows` as evenly as it goes, the shorter rows first. */
export function balancedRows(count: number, rows: number): number[] {
  const short = Math.floor(count / rows);
  const long = count % rows;
  return Array.from({ length: rows }, (_, i) =>
    i < rows - long ? short : short + 1,
  );
}

export interface MosaicOptions {
  /** The space between panels, in px. */
  gap: number;
  /** At most this many panels to a row. */
  maxColumns?: number;
  /** No row shorter than this, in px; rows that can't all fit scroll. */
  minRowHeight?: number;
}

/**
 * How many panels go in each row, top to bottom, for `count` panels on a
 * stage `width` by `height`. Of the layouts with the fewest rows that tie,
 * the first: so a stage that fits two either way puts them side by side.
 */
export function mosaicRows(
  count: number,
  width: number,
  height: number,
  { gap, maxColumns = Infinity, minRowHeight = 0 }: MosaicOptions,
): number[] {
  if (count <= 0) return [];
  let best: number[] | null = null;
  let bestWidth = -1;
  for (let rows = 1; rows <= count; rows++) {
    const columns = Math.ceil(count / rows);
    if (columns > maxColumns) continue;
    const rowHeight = Math.max(
      minRowHeight,
      (height - (rows - 1) * gap) / rows,
    );
    const panelWidth = (width - (columns - 1) * gap) / columns;
    const smallest = pictureWidth(panelWidth, rowHeight);
    // Half a pixel either way is a tie, which the fewer rows win.
    if (smallest > bestWidth + 0.5) {
      best = balancedRows(count, rows);
      bestWidth = smallest;
    }
  }
  // A cap no layout meets (none does when `maxColumns` < 1): one column.
  return best ?? balancedRows(count, count);
}
