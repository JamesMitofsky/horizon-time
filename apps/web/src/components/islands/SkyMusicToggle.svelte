<script lang="ts">
  import { onMount } from "svelte";
  import { MUSIC_SWITCH_ATTR, skyMusic } from "@/lib/music/sky-music.svelte";

  /**
   * The music's switch (lib/music), drawn as a pen sketch: a note with its
   * sound rippling off it while the song can be heard, and a stroke dashed
   * through it, drawn in as a hand would, while it can't — turned off, or
   * not yet let start by the browser, which waits for the reader's first
   * tap on an iPhone or iPad. In each page's nav, while the music carries
   * on across pages; mounting it is what lets the music start, so it never
   * plays on a page without its switch.
   */
  let { class: className = "" }: { class?: string } = $props();

  /* Drawn silent, as the server draws it, until mounted, so the markup
     matches what the server sent; it reads the music once mounted. Moves
     are drawn only from the frame after, so a page opened while the song
     plays shows it playing rather than drawing the ripples in; the song
     starting, or stopping, after that draws its change. */
  let mounted = $state(false);
  let animate = $state(false);
  onMount(() => {
    skyMusic.arm();
    mounted = true;
    const frame = requestAnimationFrame(() => (animate = true));
    return () => cancelAnimationFrame(frame);
  });
  const on = $derived(mounted && skyMusic.playing);
</script>

<button
  type="button"
  {...{ [MUSIC_SWITCH_ATTR]: "" }}
  class="switch -m-1.5 p-1.5 text-muted transition-colors hover:text-ink {className}"
  class:off={!on}
  class:animate
  aria-label={on ? "Turn the music off" : "Play the music"}
  aria-pressed={on}
  title={on ? "Music playing" : "Music off"}
  onclick={() => skyMusic.toggle()}
>
  <svg
    viewBox="0 0 24 24"
    width="22"
    height="22"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <!-- The note: its head a loop that doesn't quite close, its stem a
         little off true, its flag one flick of the pen. -->
    <path
      d="M9.3 17.2c-1.5-1-4-.4-4.6 1.2-.5 1.5 1.3 2.6 3 2 1.7-.6 2.5-2 1.8-3.2-.3-.5-.8-.7-1.4-.6"
    />
    <path d="M9.6 18.3c.1-4.2.3-8.6.5-13" />
    <path d="M10.1 5.3c2 .6 3.7 1.5 4.3 3.1.4 1.1.2 2.2-.5 3.1" />
    <!-- Its sound, while on. -->
    <path class="ripple" d="M16.9 11.3c.8.8.9 2 .3 2.9" />
    <path class="ripple" d="M18.9 9.4c1.6 1.6 1.8 4.4.4 6.3" />
    <!-- The stroke through it, while off. -->
    <path class="strike" pathLength="1" d="M4.1 5.2c5 4.4 10.1 9.3 15.5 14.6" />
  </svg>
</button>

<style>
  .switch {
    display: inline-flex;
    align-items: center;
    cursor: pointer;
    /* Room to tap without the nav growing taller. */
    touch-action: manipulation;
  }

  /* The strike runs its length as one dash, with a gap longer than the
     stroke and its round cap, so offsetting the dash past its length rubs
     the stroke out whole, and bringing it back draws it in as a pen would. */
  .strike {
    stroke-dasharray: 1 3;
    stroke-dashoffset: 1.5;
  }

  .off .strike {
    stroke-dashoffset: 0;
  }

  /* The ripples die away rather than being rubbed out. */
  .off .ripple {
    opacity: 0;
  }

  .animate .strike {
    transition: stroke-dashoffset 320ms cubic-bezier(0.6, 0, 0.3, 1);
  }

  .animate .ripple {
    transition: opacity 220ms ease-out;
  }

  /* The strike follows the ripples out, and they follow it away. */
  .animate.off .strike {
    transition-delay: 120ms;
  }

  .animate:not(.off) .ripple {
    transition-delay: 220ms;
  }
</style>
