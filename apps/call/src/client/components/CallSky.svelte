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
  import paperNoise from "@horizon-time/web/assets/sky/paper-noise.webp";
  import PageSky from "@horizon-time/web/components/PageSky.svelte";
  import { callStage } from "../call-stage.svelte.ts";

  $effect(() => {
    if (!callStage.active) return;
    const root = document.documentElement;
    root.dataset.scheme = "dark";
    return () => {
      delete root.dataset.scheme;
    };
  });
</script>

{#if callStage.active}
  <div
    class="pointer-events-none fixed inset-0 -z-10 bg-[oklch(0.23_0.006_270)]"
    style:background-image="url({paperNoise.src})"
    aria-hidden="true"
  ></div>
{:else}
  <PageSky source="now" />
{/if}
