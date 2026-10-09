/**
 * What the page's sky is drawn for. Every page says so to its sky
 * (PageSky.svelte): a moment known on the server, `"live"` for one worked out
 * in the browser, or nothing for a page with no sky. The sky outlives the
 * pages it is drawn behind — the site navigates without reloading, and keeps
 * the sky up from one page to the next (Base.astro) — so a live page's island
 * hands its moment over here rather than drawing a sky of its own.
 */
import type { HorizonCoordinates } from "@horizon-time/core";

/** A moment and the place its sky is read over. */
export interface SkyMoment {
  at: Date;
  place: HorizonCoordinates;
}

export type PageSkySource = SkyMoment | "live";

/** A live island's say over the sky: a moment, null for no sky, or undefined
    while it can't yet tell — still looking for the place — and the sky
    already up should stay. */
interface Claim {
  moment: SkyMoment | null | undefined;
}

/* The island whose moment the sky shows: the one mounted last, since during a
   navigation the new page's island can mount before the old one's goes. Raw,
   so the claim compared on release is the one stored. */
let current = $state.raw<Claim | null>(null);

/** The live page's moment, or undefined while it has none to give. */
export const liveSky = {
  get moment() {
    return current?.moment;
  },
};

/** Draws the sky of a live page at `moment` for as long as the calling
    component is mounted. Call while it initialises. Returning undefined keeps
    whatever sky is up — the one the reader came from — rather than blanking
    it for the moment it takes this page to find its own. */
export function drawLiveSky(moment: () => SkyMoment | null | undefined) {
  const claim = $state<Claim>({ moment: undefined });
  $effect(() => {
    claim.moment = moment();
  });
  $effect(() => {
    current = claim;
    return () => {
      if (current === claim) current = null;
    };
  });
}
