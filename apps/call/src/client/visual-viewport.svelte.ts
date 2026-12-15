/**
 * The part of the window the reader can see while an on-screen keyboard
 * is up, for pinning the call to it (CallView.svelte).
 *
 * A phone's keyboard doesn't resize the page in Safari: the layout
 * viewport keeps its height (so `dvh` doesn't change), the keyboard covers
 * its lower part, and Safari pans the visual viewport up within it to keep
 * the focused field in view, taking everything on the page up with it.
 * `interactive-widget=resizes-content` in the viewport meta would ask it to
 * resize instead, but WebKit only began reading that in iOS 27.3, and
 * not reliably for that value (WebKit bug 259770). So the call reads the visual
 * viewport itself: it moves itself down by as far as Safari panned
 * (`top`), which keeps it where it was on the screen, and gives the chat
 * the height above the keyboard (`height`).
 *
 * Only while the page is at its own scale. A pinch zoom moves the visual
 * viewport too, and following it would undo the zoom; the keyboard never
 * changes the scale, so it's told apart by that.
 */

/** The visual viewport's offset from the layout viewport's top, and its
    height, in CSS pixels; both null where there's nothing to follow. */
export interface Visible {
  top: number;
  height: number | null;
}

export function visibleViewport(): { readonly current: Visible } {
  let current = $state<Visible>({ top: 0, height: null });
  $effect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const read = () => {
      const zoomed = Math.abs(vv.scale - 1) > 0.01;
      current = zoomed
        ? { top: 0, height: null }
        : { top: vv.offsetTop, height: vv.height };
    };
    read();
    vv.addEventListener("resize", read);
    vv.addEventListener("scroll", read);
    return () => {
      vv.removeEventListener("resize", read);
      vv.removeEventListener("scroll", read);
    };
  });
  return {
    get current() {
      return current;
    },
  };
}
