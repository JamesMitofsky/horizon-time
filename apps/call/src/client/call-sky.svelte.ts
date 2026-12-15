/**
 * The sky behind the page, as the call claims it. Every page is drawn under
 * the site's sky for now where the reader is (`"now"`, Page.astro), until a
 * call is under way: then the call hands its own moment here
 * (`drawCallSky`, from CallView.svelte), Horizon Time averaged over everyone
 * in it (shared/mean-sky.ts), and the sky (CallSky.svelte) eases over to it,
 * and back to the reader's own once the call ends.
 *
 * Shared through this module's state rather than props, because the sky and
 * the call are separate islands on the page (Page.astro), which share their
 * modules but nothing else.
 */
import type { CallSkyMoment } from "../shared/mean-sky.ts";

/** A claim on the sky: a moment, or null for none to give (nobody in the
    call placed, say), which leaves the reader's own sky up. */
interface Claim {
  moment: CallSkyMoment | null;
}

/* The claim mounted last. Raw, so the claim compared on release is the one
   stored. */
let current = $state.raw<Claim | null>(null);

export const callSky = {
  /** The moment the call asks the sky to show, or null for the reader's
      own now. */
  get moment(): CallSkyMoment | null {
    return current?.moment ?? null;
  },
};

/** Draws the sky at `moment` for as long as the calling component is
    mounted. Call while it initialises. */
export function drawCallSky(moment: () => CallSkyMoment | null) {
  const claim = $state<Claim>({ moment: null });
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
