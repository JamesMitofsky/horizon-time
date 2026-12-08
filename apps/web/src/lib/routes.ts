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
/** One shared moment, as a link from the planner names it. Rendered on demand,
    because a link preview is built from the HTML a crawler fetches, and only a
    server can put this moment's own image into it. */
export const SHARED_PATH = "/shared";
/** That page's link-preview image. */
export const SHARED_IMAGE_PATH = `${SHARED_PATH}.png`;
/** That moment as a calendar file. */
export const SHARED_CALENDAR_PATH = `${SHARED_PATH}.ics`;
/** The apps: Horizon Time & Calendar for iPhone, and where to get it, and
    for Android; the Apple Watch faces to add, and the watch face for
    Garmin; and how the iPhone app works out daylight and twilight.
    Static. */
export const APPS_PATH = "/apps";
/** Where that page's parts used to be, each its own page, sent on to it for
    good (astro.config.mjs's `redirects`): the App Store listings and the
    links already out in the world name them. */
export const APP_PAGE_REDIRECTS = {
  "/ios-app": APPS_PATH,
  "/apple-watch": `${APPS_PATH}#watches`,
};
/** Where those faces' `.watchface` files are served from (public/watch-faces).
    vercel.json gives them the MIME type Safari installs a face by, so it names
    this path too. */
export const WATCH_FACES_PATH = "/watch-faces";
/** The reader's rough place, from their IP (pages/api/approximate-location).
    Fetched by every live page's island, and preloaded from its head
    (Base.astro) so the lookup is out before the island's script is. */
export const APPROXIMATE_LOCATION_PATH = "/api/approximate-location";
/** What the site and the apps learn about a reader, and what becomes of it:
    the policy each App Store listing links to. Static, and noindex. */
export const PRIVACY_POLICY_PATH = "/privacy-policy";
/** The terms the site and the apps are offered on. Static, and noindex. */
export const TERMS_OF_SERVICE_PATH = "/terms-of-service";
/** What Horizon Time is and how to read it, and where it can be had. Static. */
export const INFO_PATH = "/info";

/** Where the pages reached only by their address live: noindex, linked from
    nowhere, and out of the sitemap (`UNLISTED_PATHS`). Each is its own
    document rather than one of the site's, with no nav or footer. Kept under
    one prefix so that what is unlisted can be read off the address. */
export const UNLISTED_PREFIX = "/unlisted";

/** Horizon Time now at a few people's home bases, listed by name. Static. */
export const HOME_BASE_PATH = `${UNLISTED_PREFIX}/home-base`;

/** The retreat weekend's schedule along the sky over the house. Static. */
export const RETREAT_PATH = `${UNLISTED_PREFIX}/retreat`;

/** Sky Search: a few documents, each a picture leading somewhere, floating
    in the sky over the reader around a search. Static. */
export const SKY_SEARCH_PATH = `${UNLISTED_PREFIX}/sky-search`;

/** Where the unlisted pages were before they moved under `UNLISTED_PREFIX`,
    sent on for good (astro.config.mjs's `redirects`), since their addresses
    were already handed out. */
export const UNLISTED_PAGE_REDIRECTS = {
  "/home-base": HOME_BASE_PATH,
  "/retreat": RETREAT_PATH,
};

/** The hourly forecast over that page's house, from the National Weather
    Service by way of the site, so a reader's browser asks only the site.
    On demand, and cached at the edge for half an hour. */
export const RETREAT_FORECAST_PATH = "/api/retreat-forecast";

/** Pages marked noindex, which the sitemap leaves out too (astro.config.mjs):
    a sitemap that listed them would ask a search engine to crawl what each
    one asks it not to index. A shared moment's page only means something with
    a moment in its query; the policy and the terms are reached from the foot
    of every page and the App Store, never from a search. */
export const UNLISTED_PATHS = [
  SHARED_PATH,
  PRIVACY_POLICY_PATH,
  TERMS_OF_SERVICE_PATH,
  HOME_BASE_PATH,
  RETREAT_PATH,
  SKY_SEARCH_PATH,
];
