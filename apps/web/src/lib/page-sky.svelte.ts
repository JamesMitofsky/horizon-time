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

/** The sky a live page opens under before it knows its moment, and keeps
    where it never finds one: plain day — high noon on the equator, at the
    equinox, where the sun stands near the zenith and the sky is its daytime
    blue, with no glow to say which way the sun is. Drawn on the server, so
    the page is in a sky from its first paint rather than on a plain ground
    that the real sky then lands on; the real sky, once known, eases in from
    it as any change of sky does (Sky.svelte). A fixed moment, so the server
    and the browser draw the same stand-in and hydration changes nothing. */
export const STAND_IN_SKY: SkyMoment = {
  at: new Date("2000-03-20T12:00:00Z"),
  place: { latitude: 0, longitude: 0 },
};

/** A live island's say over the sky: a moment, null for none — no place to
    read one at, which leaves the stand-in up — or undefined while it can't
    yet tell — still looking for the place — and the sky already up should
    stay. */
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
    whatever sky is up — the one the reader came from — rather than dropping
    to the stand-in for the moment it takes this page to find its own; null
    says there is no moment to draw, and the stand-in is what's drawn. */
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
