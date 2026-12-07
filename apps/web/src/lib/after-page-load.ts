/**
 * Runs `run` once the page has finished loading — every image, font and
 * script it asked for — and the browser has a moment to spare, for work the
 * page wants soon but must never hold up: a download it will probably need,
 * started where it can't compete with the page's own.
 */
export function afterPageLoad(run: () => void) {
  const whenIdle = () => {
    if (window.requestIdleCallback)
      window.requestIdleCallback(run, { timeout: 2000 });
    else setTimeout(run, 1);
  };
  if (document.readyState === "complete") whenIdle();
  else window.addEventListener("load", whenIdle, { once: true });
}
