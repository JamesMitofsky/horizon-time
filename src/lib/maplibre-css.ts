import maplibreCssUrl from "maplibre-gl/dist/maplibre-gl.css?url";

/**
 * Links MapLibre's stylesheet from inside the map island, rather than letting
 * a plain `import "maplibre-gl/dist/maplibre-gl.css"` hoist it into the site's
 * stylesheet.
 *
 * The site builds one stylesheet for every page (`cssCodeSplit: false` in
 * astro.config.mjs — see there for why) and inlines it into each document.
 * A static CSS import is bundler-static, so MapLibre's ~70 KB of control and
 * popup rules would sit in the `<head>` of every article to serve the handful
 * of posts with a map. `?url` takes the file out of that graph: Vite emits it
 * as an ordinary asset and hands back its URL, and the `<link>` is added when
 * the island runs — already after the page has painted, and cached by the
 * browser across navigations.
 *
 * Nothing waits on it. The canvas draws without these rules and the map's
 * loading frame covers it until it reports ready. Guarded by id so several
 * maps on one page link it once. The Playground exhibits carry their own copy
 * of this — snippets there may not import from the site.
 */
const LINK_ID = "maplibre-gl-css";

export function ensureMaplibreCss(): void {
  if (typeof document === "undefined" || document.getElementById(LINK_ID)) {
    return;
  }
  const link = document.createElement("link");
  link.id = LINK_ID;
  link.rel = "stylesheet";
  link.href = maplibreCssUrl;
  // Appended, not prepended: the site's own popup and control overrides have
  // to win ties against MapLibre's base rules.
  document.head.appendChild(link);
}
