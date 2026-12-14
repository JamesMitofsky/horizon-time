<script lang="ts">
  import { onMount, untrack } from "svelte";
  /* Relative imports, not `@/`: the call service draws this sky too
     (apps/call), and the alias is this site's tsconfig, which doesn't reach
     a file built there. */
  import Sky from "./Sky.svelte";
  import {
    isFoundInBrowser,
    liveSky,
    type PageSkySource,
    type SkyMoment,
  } from "../../lib/page-sky.svelte";
  import { ViewerLocation } from "../../lib/viewer-location.svelte";

  /**
   * The page's sky, as the page says what it is drawn for (lib/page-sky).
   * Rendered once and kept across navigations (Base.astro), taking each new
   * page's `source` as a new prop, so going to a page whose moment draws the
   * same sky changes nothing, and one whose moment differs eases into it.
   * `onshown` hears each moment the sky is drawn for, as the reader sees it;
   * the site's music follows it (SitePageSky.svelte).
   */
  let {
    source,
    onshown,
  }: {
    source: PageSkySource;
    onshown?: (moment: SkyMoment | null) => void;
  } = $props();

  const MINUTE_MS = 60 * 1000;

  /* Now where the reader is, for a page that names no moment of its own
     (`"now"`). Found the way a live page's island finds it, without asking
     the reader anything, and kept across navigations as the sky is, so it's
     looked for once a visit rather than on every such page. Only the place:
     the sky has no use for its zone. */
  const here = new ViewerLocation({ withTimeZone: false });
  let now = $state(new Date());

  $effect(() => {
    if (source !== "now") return;
    /* Untracked: what `find` reads of the place isn't this effect's to
       follow, only whether the page wants now's sky. A look already out is
       abandoned on leaving for a page that doesn't, and started again on
       coming back. */
    return untrack(() => {
      /* The clock has stood still while another page's sky was up. */
      now = new Date();
      return here.find();
    });
  });

  /* On the wall-clock minute, while the page shows now's sky. Re-aimed each
     time rather than run as an interval, which would drift. */
  $effect(() => {
    if (source !== "now") return;
    const next = Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS + MINUTE_MS;
    const timer = setTimeout(
      () => (now = new Date()),
      Math.max(0, next - Date.now()),
    );
    return () => clearTimeout(timer);
  });

  /* A tab coming back from the background catches up at once, since
     background timers are throttled. */
  onMount(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") now = new Date();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  });

  /* What the page asks for: a moment, null for none — no place to read one
     at — or undefined while it can't yet tell. */
  const asked = $derived.by((): SkyMoment | null | undefined => {
    if (source === "none") return null;
    if (source === "live") return liveSky.moment;
    if (source !== "now") return source;
    if (here.place) return { at: now, place: here.place };
    return here.finding ? undefined : null;
  });

  /* The sky last drawn, kept while the page has no moment yet to give: the
     reader stays under the sky they came from, rather than seeing it blank
     and come back. Plain, not state: it only remembers what the derived
     last settled on. */
  let last: SkyMoment | null = null;
  const shown = $derived.by(() => {
    if (asked !== undefined) last = asked;
    return last;
  });

  $effect(() => onshown?.(shown));
</script>

<!-- A page with no sky to show yet — opened cold, or its place never found
     — is drawn under the stand-in rather than on the plain ground: a sky from
     the first paint, which the page's own eases in over. Only a page that
     asks for none (`"none"`) is left on the plain ground. -->
<Sky
  at={shown?.at ?? null}
  place={shown?.place ?? null}
  standIn={isFoundInBrowser(source)}
/>
