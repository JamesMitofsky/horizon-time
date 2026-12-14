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
 *
 * Before any of that, the new page's pictures are loaded (`loadImages`), and
 * its islands' modules (`loadIslands`), so it comes in drawn whole.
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

/* The longest the router waits on a new page's pictures before swapping it in
   anyway: long enough for a file the browser already has, or a small one
   coming down quickly, short enough that a slow one never holds the page up
   noticeably. It then lands after the swap, as it would have. */
const IMAGE_WAIT_MS = 300;

/**
 * Has the browser fetch and decode the pictures the new page shows at once
 * (every `<img>` not marked lazy), so that they are drawn in the first frame
 * the page is, rather than a few frames after it, with their alt text showing
 * in the meantime. Astro's router waits on the new page's stylesheets before
 * it swaps, but not on its pictures. Pictures in what is kept across pages are
 * already up, and left alone. Waits `IMAGE_WAIT_MS` at most; a picture that
 * fails to load is the page's to show as it would.
 */
export async function loadImages(next: Document, signal: AbortSignal) {
  const images = [...next.body.querySelectorAll("img")].filter(
    (img) => img.loading !== "lazy" && !img.closest(`[${PERSIST_ATTR}]`),
  );
  if (images.length === 0 || signal.aborted) return;
  const decoded = images.map((img) => {
    const probe = new Image();
    if (img.sizes) probe.sizes = img.sizes;
    if (img.srcset) probe.srcset = img.srcset;
    probe.src = img.src;
    return probe.decode().catch(() => {});
  });
  await Promise.race([
    Promise.all(decoded),
    new Promise((resolve) => setTimeout(resolve, IMAGE_WAIT_MS)),
  ]);
}

/* The longest the router waits on a new page's islands' modules before
   swapping it in anyway. Longer than for pictures, since an island not yet
   mounted is a gap in the page, often most of it, where a picture not yet
   drawn is a gap of its own size; still short enough that a click on a slow
   connection isn't left looking ignored. Pages the nav leads to have usually
   had their modules loaded already (lib/page-warm), and then there is no
   wait at all. */
const ISLAND_WAIT_MS = 500;

/* What an island loads to mount: its component, its framework's renderer, and
   whatever runs before it hydrates. */
const ISLAND_MODULE_ATTRS = [
  "component-url",
  "renderer-url",
  "before-hydration-url",
];

/** The modules the islands in `doc` load to mount, as absolute URLs on this
    site. */
export function islandModules(doc: Document): string[] {
  const urls = new Set<string>();
  for (const island of doc.querySelectorAll("astro-island")) {
    for (const attr of ISLAND_MODULE_ATTRS) {
      const value = island.getAttribute(attr);
      if (!value) continue;
      const url = new URL(value, location.href);
      if (url.origin === location.origin) urls.add(url.href);
    }
  }
  return [...urls];
}

/** Imports `urls`, each with everything it imports, so that an island asking
    for one finds it already evaluated. A module that fails is left for the
    island to fail on, as it would have. */
export const importModules = (urls: string[]) =>
  Promise.all(
    urls.map((url) => import(/* @vite-ignore */ url).catch(() => {})),
  );

/**
 * Has the browser fetch and evaluate the modules of the new page's islands,
 * so that each mounts as the page is swapped in rather than after its modules
 * come down: a `client:only` island is empty until it mounts, and without this
 * the page would come in with a hole where it goes, filled a round trip or two
 * later. Astro's router fetches the new page, but none of what its islands
 * import. Waits `ISLAND_WAIT_MS` at most; past that the islands mount after the
 * swap, as they would have.
 *
 * The modules are evaluated on the page being left, so an island's modules
 * must do nothing at the top level that belongs to the page they're for.
 */
export async function loadIslands(next: Document, signal: AbortSignal) {
  const urls = islandModules(next);
  if (urls.length === 0 || signal.aborted) return;
  await Promise.race([
    importModules(urls),
    new Promise((resolve) => setTimeout(resolve, ISLAND_WAIT_MS)),
  ]);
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
