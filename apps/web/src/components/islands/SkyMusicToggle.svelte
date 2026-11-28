<script lang="ts">
  import { onMount } from "svelte";
  import { Pause, Play } from "@lucide/svelte";
  import { skyMusic } from "@/lib/music/sky-music.svelte";

  /**
   * Turns the site's music on and off (lib/music). Drawn in each page's nav,
   * while the music itself carries on across pages, so a page opened while
   * it plays mounts its toggle already on.
   */
  let { class: className = "" }: { class?: string } = $props();

  /* Drawn off on the server, which never plays, and on hydration, so the
     markup matches what the server sent; it reads the music once mounted. */
  let mounted = $state(false);
  onMount(() => (mounted = true));
  const on = $derived(mounted && skyMusic.playing);
</script>

<button
  type="button"
  class="inline-flex items-center gap-1 font-medium text-muted transition-colors hover:text-gray-900 dark:hover:text-gray-100 {className}"
  aria-pressed={on}
  onclick={() => skyMusic.toggle()}
>
  {#if on}
    <Pause size={14} aria-hidden="true" />
  {:else}
    <Play size={14} aria-hidden="true" />
  {/if}
  Music
</button>
