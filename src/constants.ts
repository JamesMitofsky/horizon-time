/** The site's name, and the whole `<title>` of a page that has none of its own. */
export const siteName = "Horizon Time";

/** Site-wide fallback for `<meta name="description">` and `og:description`.
 *
 * Self-contained on purpose: a short tagline leaves a search engine room it
 * will fill from the page itself, so the description has to say what Horizon
 * Time is and what the site does with it without leaning on the title. */
export const siteDescription =
  "Convert clock time to Horizon Time — how long since or until the sun crosses the horizon where you are — and share any moment as a link.";

/** The place the converter opens on before it knows the reader's own, named
 * as its place line shows it. */
export const homePlace = "DC";

/** Where `homePlace` is. */
export const homeCoordinates = {
  latitude: 38.9072,
  longitude: -77.0369,
};
