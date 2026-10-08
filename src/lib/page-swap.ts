/**
 * How the site swaps one page for the next when it navigates without
 * reloading (Astro's `ClientRouter`, in Base.astro): as Astro does itself,
 * except that what is kept across pages (`transition:persist`) is left exactly
 * where it is, rather than taken out of the page and put back.
 *
 * Astro keeps such an element by moving it into the new body. Where the
 * browser has `moveBefore`, that move keeps everything about it; where it
 * doesn't — Safari, as of this writing — it is a removal and an insertion,
 * which restarts every animation in it and replays every entry transition:
 * the clouds would jump back to where they started and the stars fade in
 * again on every navigation. Kept in place instead, it is never touched.
 *
 * Only the body's own children can be kept in place, since everything else
 * is swapped out around them.
 */
import { swapFunctions } from "astro:transitions/client";

const PERSIST_ATTR = "data-astro-transition-persist";

/* What the sky sets on <html> (Sky.svelte). The sky outlives the swap, and
   so does what it says about the page's scheme: the new page's own <html>
   says only what its server knew, which on a live page is nothing, and taking
   that would drop the page into the device's scheme under a sky that hasn't
   changed. */
const SKY_ROOT_ATTRS = ["data-scheme", "data-scheme-turning"];

export function swapPage(next: Document) {
  const root = document.documentElement;
  const skyAttrs = SKY_ROOT_ATTRS.map(
    (name) => [name, root.getAttribute(name)] as const,
  );
  swapFunctions.deselectScripts(next);
  swapFunctions.swapRootAttributes(next);
  for (const [name, value] of skyAttrs) {
    if (value === null) root.removeAttribute(name);
    else root.setAttribute(name, value);
  }
  swapFunctions.swapHeadElements(next);
  const restoreFocus = swapFunctions.saveFocus();
  swapBody(next.body);
  restoreFocus();
}

function swapBody(next: HTMLElement) {
  const body = document.body;
  for (const { name } of [...body.attributes]) body.removeAttribute(name);
  for (const { name, value } of next.attributes) body.setAttribute(name, value);

  const kept = new Map<string, Element>();
  for (const child of body.children) {
    const id = child.getAttribute(PERSIST_ATTR);
    if (id) kept.set(id, child);
  }

  /* The new body's children, with the current page's own standing in for
     each one it keeps. */
  const order = [...next.childNodes].map((node) => {
    const id = node instanceof Element && node.getAttribute(PERSIST_ATTR);
    const keep = id ? kept.get(id) : undefined;
    if (!keep) return node;
    takeProps(keep, node as Element);
    return keep;
  });

  const keeping = new Set(order);
  for (const node of [...body.childNodes]) {
    if (!keeping.has(node)) node.remove();
  }
  /* The new nodes go in around the kept ones, which stay put. Kept ones the
     new page orders differently are moved, as Astro would have. */
  let cursor = body.firstChild;
  for (const node of order) {
    if (node === cursor) cursor = cursor.nextSibling;
    else body.insertBefore(node, cursor);
  }
}

/* A kept island takes the new page's props, as Astro's own swap has it do —
   unless it is marked to keep its own (`transition:persist-props`). Setting
   them re-hydrates it in place, which hands a mounted component its new props
   rather than mounting it again. */
function takeProps(kept: Element, next: Element) {
  if (kept.localName !== "astro-island" || next.localName !== "astro-island")
    return;
  const persistProps = (kept as HTMLElement).dataset
    .astroTransitionPersistProps;
  if (persistProps != null && persistProps !== "false") return;
  const props = next.getAttribute("props");
  if (props === null || props === kept.getAttribute("props")) return;
  kept.setAttribute("ssr", "");
  kept.setAttribute("props", props);
}
