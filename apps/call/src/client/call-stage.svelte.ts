/**
 * Whether a call is on screen, which takes the page's sky away. Every page
 * is drawn under the site's sky for now where the reader is (Page.astro),
 * but in a call each person's panel carries their own sky (Tile.svelte),
 * and the reader's behind them would hide any panel whose sky matched it:
 * a day panel on a day page, a night one on a night page. So while a call
 * is mounted (`claimCallStage`, from CallView.svelte) the page is a neutral
 * stage instead, no one's time, which every sky stands out against
 * (CallSky.svelte).
 *
 * Shared through this module's state rather than props, because the sky and
 * the call are separate islands on the page (Page.astro), which share their
 * modules but nothing else.
 */

import { untrack } from "svelte";

/** The stage: oklch(0.23 0.006 270), in sRGB hex since `theme-color` is
    read by browsers that predate oklch. It's also the page's canvas while
    a call is on (CallSky.svelte), which is all Safari shows where it won't
    draw the page: under its toolbar and the bar over its keyboard. */
export const STAGE = "#1c1d20";

let claims = $state(0);

export const callStage = {
  /** A call is on screen. */
  get active(): boolean {
    return claims > 0;
  },
};

/** Holds the stage for as long as the calling component is mounted. Call
    while it initialises. */
export function claimCallStage() {
  /* Untracked, since the count is read to be written: tracked, the
     effect would re-run on its own write. */
  $effect(() => {
    untrack(() => claims++);
    return () => untrack(() => claims--);
  });
}
