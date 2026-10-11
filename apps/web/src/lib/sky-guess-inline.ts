/**
 * Paints the guessed sky (sky-guess.ts) before the page's first paint. Run
 * inline from the head of every live page (Base.astro), bundled by
 * `?inline-script` (integrations/inline-script.mjs), so it has run before
 * the body — and the stand-in sky's ground in it, which reads these
 * properties — is parsed.
 *
 * Only ever while the head is being parsed, which is when there is no body
 * yet: run again later — Astro's router doesn't, but nothing here depends on
 * that — it would repaint a sky the page has already drawn for real, and
 * so does nothing. Any failure leaves the stand-in as the server drew it.
 */
import { guessSky } from "./sky-guess";

if (!document.body) {
  try {
    const root = document.documentElement;
    const { scheme, properties } = guessSky(new Date());
    for (const [name, value] of Object.entries(properties)) {
      root.style.setProperty(name, value);
    }
    root.dataset.scheme = scheme;
  } catch {
    /* The stand-in stays. */
  }
}
