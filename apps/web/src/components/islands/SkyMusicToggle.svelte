<script lang="ts">
  import { onMount } from "svelte";
  import { MUSIC_SWITCH_ATTR, skyMusic } from "@/lib/music/sky-music.svelte";

  /**
   * The music's switch (lib/music), drawn as a pen sketch: a note with its
   * sound rippling off it while the song can be heard, and a stroke dashed
   * through it, drawn in as a hand would, while it can't — turned off, or
   * not yet let start by the browser, which waits for the reader's first
   * tap on an iPhone or iPad. A round button in the bottom-right corner of
   * every page (Base.astro), kept in place across navigations as the music
   * plays on across them; mounting it is what lets the music start, so it
   * never plays on a page without its switch. Its caller draws the button's
   * disc (`class`); the note is drawn dead centre in it.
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
  class="switch text-ink transition-opacity hover:opacity-70 {className}"
  class:off={!on}
  class:animate
  aria-label={on ? "Turn the music off" : "Play the music"}
  aria-pressed={on}
  title={on ? "Music playing" : "Music off"}
  onclick={() => skyMusic.toggle()}
>
  <!-- The viewBox is shifted to centre what is drawn rather than the box it
       was drawn in: everything the note draws, in either state, spans
       4.1–20.24 across and 5.2–20.57 down, so its middle is at
       (12.17, 12.89), not (12, 12). Centred on both states together, so the
       note doesn't move when the strike or the ripples come and go. -->
  <svg
    viewBox="0.17 0.89 24 24"
    width="26"
    height="26"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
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
    <!-- Its sound, while on, pulsing out from the note. -->
    <g class="ripples">
      <path class="ripple" d="M16.9 11.3c.8.8.9 2 .3 2.9" />
      <path class="ripple" d="M18.9 9.4c1.6 1.6 1.8 4.4.4 6.3" />
    </g>
    <!-- The stroke through it, while off. -->
    <path class="strike" pathLength="1" d="M4.1 5.2c5 4.4 10.1 9.3 15.5 14.6" />
  </svg>
</button>

<style>
  /* In the page's full ink rather than a caption's thinned ink, so it reads
     as a control; the note sits dead centre in whatever box it is given. */
  .switch {
    display: inline-grid;
    place-items: center;
    cursor: pointer;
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
  .off .ripples {
    opacity: 0;
  }

  /* While the song plays, each ripple swells out from the note and ebbs
     back, the outer one after the inner, as sound spreads; stilled while
     the song is silent, where they aren't seen. */
  .ripple {
    transform-box: fill-box;
    transform-origin: left center;
    animation: ripple 1.8s ease-in-out infinite;
  }

  .ripple + .ripple {
    animation-delay: 0.3s;
  }

  .off .ripple {
    animation-play-state: paused;
  }

  @keyframes ripple {
    0%,
    100% {
      opacity: 1;
      transform: translateX(0);
    }
    50% {
      opacity: 0.35;
      transform: translateX(0.8px);
    }
  }

  .animate .strike {
    transition: stroke-dashoffset 320ms cubic-bezier(0.6, 0, 0.3, 1);
  }

  .animate .ripples {
    transition: opacity 220ms ease-out;
  }

  /* The strike follows the ripples out, and they follow it away. */
  .animate.off .strike {
    transition-delay: 120ms;
  }

  .animate:not(.off) .ripples {
    transition-delay: 220ms;
  }
</style>
