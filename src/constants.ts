/** Site-wide fallback for `<meta name="description">` and `og:description`.
 *
 * Written long (~150 characters) and self-contained on purpose. A short tagline
 * leaves Google room it will fill from the page itself — usually nav labels and
 * link text — so the description has to name who the site belongs to and what
 * is on it without leaning on the title or the surrounding page. Pages with a
 * subject of their own pass their own `description` to `Base` instead. */
export const oneLinerDescription =
  "I'm James Mitofsky, a software engineer interested in user experience, language, and tech for good. This site houses my many thoughts, tools, and maps.";

/** Where I live, as the `/` page's Horizon Time line names it — "DC" rather
 * than the bio's "Washington, DC": the line is a quiet aside, and the bio above
 * it has already named the place in full. */
export const homePlace = "DC";

/** Where Horizon Time on `/` is computed from. */
export const homeCoordinates = {
  latitude: 38.9072,
  longitude: -77.0369,
};
