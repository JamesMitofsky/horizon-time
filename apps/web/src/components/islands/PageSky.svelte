<script lang="ts">
  import Sky from "@/components/islands/Sky.svelte";
  import {
    liveSky,
    type PageSkySource,
    type SkyMoment,
  } from "@/lib/page-sky.svelte";
  import { skyMusic } from "@/lib/music/sky-music.svelte";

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

  /* The music follows the sky drawn, as the reader sees it: now's on a live
     page, the planned moment's on the planner (lib/music). */
  $effect(() => skyMusic.follow(shown));
</script>

<!-- A live page with no sky to show yet — opened cold, or its place never
     found — is drawn under the stand-in rather than on the plain ground: a
     sky from the first paint, which the page's own eases in over. A page
     with no sky at all stays on the plain ground. -->
<Sky
  at={shown?.at ?? null}
  place={shown?.place ?? null}
  standIn={source === "live"}
/>
