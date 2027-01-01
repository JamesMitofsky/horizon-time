/**
 * Loads the pages a set of links leads to before the reader asks for them —
 * each page, and the modules its islands mount from — so that following one
 * swaps the page in at once, whole, with nothing left to fetch.
 *
 * Astro's router already prefetches a page's document when its link is
 * hovered, but nothing the page's islands import: those come down only once
 * the page has been swapped in, and a `client:only` island is empty until
 * they have. The router waits for them before it swaps (`loadIslands`, in
 * lib/page-swap), which closes the gap but holds the click up for as long as
 * they take; loaded here, after the current page has finished loading, they
 * are already in hand.
 *
 * Skipped where the reader has asked to save data or the connection is slow,
 * as Astro's own prefetching is.
 */
import { afterPageLoad } from "./after-page-load";
import { importModules, islandModules } from "./page-swap";

const warmed = new Set<string>();

export function warmPages(links: Iterable<HTMLAnchorElement>) {
  if (isSlowConnection()) return;
  const urls = [...links]
    .map((link) => new URL(link.href, location.href))
    .filter(
      (url) =>
        url.origin === location.origin && url.pathname !== location.pathname,
    )
    .map((url) => url.origin + url.pathname);
  afterPageLoad(() => {
    for (const url of urls) void warm(url);
  });
}

async function warm(url: string) {
  if (warmed.has(url)) return;
  warmed.add(url);
  try {
    const response = await fetch(url, { priority: "low" });
    if (!response.ok) return;
    const page = new DOMParser().parseFromString(
      await response.text(),
      "text/html",
    );
    await importModules(islandModules(page));
  } catch {
    /* Offline, or the page has gone: following the link will say so. */
    warmed.delete(url);
  }
}

function isSlowConnection() {
  const connection = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  return (
    connection?.saveData === true || /2g/.test(connection?.effectiveType ?? "")
  );
}
