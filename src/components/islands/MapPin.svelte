<script lang="ts">
  import { categoryPinSvg } from "@/lib/map-icons";

  /**
   * A category teardrop, as a DOM element rather than a GPU sprite.
   *
   * The sprite form is faster and is still what the two DC maps use, but a
   * symbol layer cannot animate a marker *in*: MapLibre forces `skipFade` on any
   * layer with `*-allow-overlap` set, so arriving symbols jump straight to full
   * opacity. Dropping `allow-overlap` to win the fade hands placement to the
   * collision system, which at city zoom silently suppresses roughly a third of
   * these pins. In the DOM the same pin is a plain element and the transition is
   * a plain transition — see `MapClusterMarkers.svelte`.
   */
  let { category }: { category: string } = $props();

  const svg = $derived(categoryPinSvg(category));
</script>

<!-- eslint-disable-next-line svelte/no-at-html-tags -- our own markup, built from a
     fixed glyph table and a fixed colour table; no user input reaches it. -->
<span class="pin">{@html svg}</span>

<style>
  .pin {
    display: block;
    line-height: 0;
    /* The shadow the sprite drew with `feDropShadow`, moved to CSS. Same
       numbers; a CSS filter follows the same alpha silhouette but is not
       clipped by the SVG's own canvas, so the pin needs no padding around it. */
    filter: drop-shadow(0 1px 1.5px rgb(0 0 0 / 0.3));
  }
</style>
