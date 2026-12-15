<script lang="ts">
  // The page's sky (apps/web's PageSky.svelte), now where the reader is,
  // until a call is on screen (call-stage.svelte.ts): then a neutral stage,
  // a charcoal with the sky's paper grain that is no one's time, so each
  // person's panel of sky stands out from it whatever their sky and the
  // reader's are. The stage is always dark, so the page is set in the dark
  // scheme over it, which the sky would otherwise set (apps/web's
  // Sky.svelte). The sky is unmounted rather than covered, so it stops
  // setting the scheme and stops drawing; its teardown clears the scheme
  // before the effect below sets it, and it sets its own again when it
  // comes back.
  //
  // The stage's colour is also the page's own while the call is on screen:
  // the root's background, which is the canvas Safari shows above the page
  // under the status bar and below it in an overscroll, and which Safari 26
  // takes for its bars' tint now that it ignores `theme-color`; and a
  // `theme-color`, for the browsers that still read one. Both go when the
  // call ends, leaving the site's own canvas (apps/web's global.css).
  import paperNoise from "@horizon-time/web/assets/sky/paper-noise.webp";
  import PageSky from "@horizon-time/web/components/PageSky.svelte";
  import { callStage } from "../call-stage.svelte.ts";

  /** The stage: oklch(0.23 0.006 270), in sRGB hex since `theme-color` is
      read by browsers that predate oklch. */
  const STAGE = "#1c1d20";

  $effect(() => {
    if (!callStage.active) return;
    const root = document.documentElement;
    root.dataset.scheme = "dark";
    root.style.backgroundColor = STAGE;
    const themeColor = document.createElement("meta");
    themeColor.name = "theme-color";
    themeColor.content = STAGE;
    document.head.append(themeColor);
    return () => {
      delete root.dataset.scheme;
      root.style.removeProperty("background-color");
      themeColor.remove();
    };
  });
</script>

{#if callStage.active}
  <div
    class="pointer-events-none fixed inset-0 -z-10"
    style:background-color={STAGE}
    style:background-image="url({paperNoise.src})"
    aria-hidden="true"
  ></div>
{:else}
  <PageSky source="now" />
{/if}
