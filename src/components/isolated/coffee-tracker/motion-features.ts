/**
 * Lifted from the coffee tracker
 * (packages/ui/src/components/cafe-map/motion-features.ts), unchanged.
 *
 * The framer-motion feature bundle, in a module of its own so it can be a chunk
 * of its own.
 *
 * `LazyMotion features={() => import(...)}` is how framer splits itself: the `m`
 * components carry only the renderer, and everything that reads a gesture or
 * runs an animation lives behind this import. One file that re-exports a single
 * binding is the whole trick — the dynamic `import()` needs a module boundary to
 * cut on, and pointing it at "framer-motion" directly would pull the package's
 * entire surface back into the parent chunk.
 *
 * `domMax`, not `domAnimation`: the time ruler drags. `domAnimation` covers
 * animations, exit animations and tap/hover/focus, but pan and drag are only in
 * `domMax`, and the dial's whole interaction is a drag with flick momentum.
 */
export { domMax as default } from "framer-motion";
