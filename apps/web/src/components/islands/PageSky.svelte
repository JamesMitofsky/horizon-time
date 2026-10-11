<script lang="ts">
  import Sky from "@/components/islands/Sky.svelte";
  import {
    STAND_IN_SKY,
    liveSky,
    type PageSkySource,
    type SkyMoment,
  } from "@/lib/page-sky.svelte";

  /**
   * The page's sky, as the page says what it is drawn for (lib/page-sky).
   * Rendered once and kept across navigations (Base.astro), taking each new
   * page's `source` as a new prop, so going to a page whose moment draws the
   * same sky changes nothing, and one whose moment differs eases into it.
   */
  let { source = null }: { source?: PageSkySource | null } = $props();

  /* The sky last drawn, kept while a live page has no moment yet to give:
     the reader stays under the sky they came from, rather than seeing it
     blank and come back. Plain, not state: it only remembers what the
     derived last settled on. */
  let last: SkyMoment | null = null;
  const shown = $derived.by(() => {
    const asked = source === "live" ? liveSky.moment : source;
    if (asked !== undefined) last = asked;
    return last;
  });

  /* A live page with no sky to show yet — opened cold, or its place never
     found — is drawn under the stand-in (lib/page-sky) rather than on the
     plain ground: a sky from the first paint, which the page's own eases in
     over. A page with no sky at all stays on the plain ground. */
  const drawn = $derived(shown ?? (source === "live" ? STAND_IN_SKY : null));
</script>

<Sky at={drawn?.at ?? null} place={drawn?.place ?? null} />
