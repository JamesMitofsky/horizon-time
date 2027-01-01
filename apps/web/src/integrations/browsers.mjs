// The browsers the site is built for, naming the floor its CSS is minified
// to (`vite.build.cssTarget` in astro.config.mjs says why one is needed at
// all) and the one its inline scripts are compiled to (inline-script.mjs).
// Safari 15 is the binding one: it only learned unprefixed `backdrop-filter`
// in 18, so it is what keeps `-webkit-backdrop-filter` in the bundle. The
// call service is built for the same ones (apps/call).
export const BROWSERS = ["chrome110", "firefox115", "safari15", "edge110"];
