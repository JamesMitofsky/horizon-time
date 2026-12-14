<script lang="ts">
  import PageSky from "@/components/islands/PageSky.svelte";
  import type { PageSkySource } from "@/lib/page-sky.svelte";
  import { skyMusic } from "@/lib/music/sky-music.svelte";

  /**
   * The site's sky (PageSky.svelte) with its music, which follows the sky
   * drawn, as the reader sees it: now's on a live page, the planned moment's
   * on the planner (lib/music). Apart from PageSky so that the call service,
   * which draws the same sky (apps/call), carries none of the music.
   */
  let { source }: { source: PageSkySource } = $props();
</script>

<PageSky {source} onshown={(moment) => skyMusic.follow(moment)} />
