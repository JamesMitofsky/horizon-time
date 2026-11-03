/**
 * The site's pages, in one place so links between them can't drift from the
 * files that serve them. No `@/` imports here or in anything it imports,
 * because astro.config.mjs reads it before the alias exists.
 */

/** Horizon Time right now, where the reader is. Static. */
export const NOW_PATH = "/";
/** The link-preview image of every page without one of its own: Horizon Time
    now, where whoever fetches it is. Rendered on demand, since it changes by
    the minute and by the place. */
export const NOW_IMAGE_PATH = "/now.png";
/** The converter, for working out a moment to share. Static. */
export const PLAN_PATH = "/plan";
/** Weeks of the sun's days around today, where the reader is, as one wave
    through sunrise and sunset. Static. */
export const MONTHS_VISUALIZED_PATH = "/months-visualized";
/** One shared moment, as a link from the planner names it. Rendered on demand,
    because a link preview is built from the HTML a crawler fetches, and only a
    server can put this moment's own image into it. */
export const SHARED_PATH = "/shared";
/** That page's link-preview image. */
export const SHARED_IMAGE_PATH = `${SHARED_PATH}.png`;
/** That moment as a calendar file. */
export const SHARED_CALENDAR_PATH = `${SHARED_PATH}.ics`;
/** The reader's rough place, from their IP (pages/api/approximate-location).
    Fetched by every live page's island, and preloaded from its head
    (Base.astro) so the lookup is out before the island's script is. */
export const APPROXIMATE_LOCATION_PATH = "/api/approximate-location";
