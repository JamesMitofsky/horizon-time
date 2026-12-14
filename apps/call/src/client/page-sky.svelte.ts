// What the page's sky (Page.astro's CallSky) is drawn for: now where the
// reader is, as on the site, except while a call is on screen, when the page
// is the plain ground. A call's tiles are each framed in the sky over their
// person; the reader's own behind them would be one more sky, and the
// biggest, with nobody's name on it. Shared between islands, which share
// this module.

let plain = $state(false);

export const pageSky = {
  get source(): "now" | "none" {
    return plain ? "none" : "now";
  },
};

/** Leaves the page on the plain ground for as long as the calling
 * component is mounted. Call while it initialises. */
export function plainGround(): void {
  $effect(() => {
    plain = true;
    return () => {
      plain = false;
    };
  });
}
