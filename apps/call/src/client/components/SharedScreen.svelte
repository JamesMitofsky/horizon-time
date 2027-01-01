<script lang="ts">
  // A shared screen, drawn at its own shape and as large as the stage
  // allows. Where its shape and the stage's differ, the sky shows beside
  // it: nothing is painted black to make up the difference.
  import Video from "./Video.svelte";

  let { track }: { track: MediaStreamTrack } = $props();

  // Unknown until the first frame, and hidden until then, so the card never
  // shows at a guessed shape. A window shared and then resized changes it.
  let aspect = $state(0);
</script>

<!-- The stage is a size container, so the card can be sized against both
     its width and its height (`cqw`, `cqh`): as wide as the stage, unless
     that would make it taller, then as tall. -->
<div class="[container-type:size] grid place-items-center">
  <div
    class={[
      "relative overflow-hidden rounded-2xl shadow-[0_18px_50px_-18px_rgb(30_20_10/0.45),0_2px_6px_rgb(30_20_10/0.08)]",
      !aspect && "invisible",
    ]}
    style:aspect-ratio={aspect || undefined}
    style:width={aspect ? `min(100cqw, ${aspect} * 100cqh)` : "100%"}
  >
    <Video {track} contain onaspect={(a) => (aspect = a)} />
  </div>
</div>
