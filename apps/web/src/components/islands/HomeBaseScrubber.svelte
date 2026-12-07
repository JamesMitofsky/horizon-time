<script lang="ts">
  import { RotateCcw } from "@lucide/svelte";

  /**
   * The home-base page's one control: how far from now every card reads, in
   * minutes, up to half a day either way, so dragging it carries each
   * person's sky through the whole of their day in step with everyone
   * else's. Unworded, as the rest of the page is: the offset is said as a
   * signed duration, and the way back to now is a glyph.
   */
  let {
    offset = $bindable(),
    scrubbing = $bindable(),
  }: {
    /** Minutes from now; 0 is now. */
    offset: number;
    /** Whether the thumb is being dragged, for the cards to follow it
        without easing. */
    scrubbing: boolean;
  } = $props();

  const SPAN = 12 * 60;

  /** An hour's tick at each hour of the span, the middle one, now, drawn
      taller. */
  const ticks = Array.from({ length: 2 * 12 + 1 }, (_, i) => ({
    at: (i / 24) * 100,
    now: i === 12,
    quarter: i % 6 === 0,
  }));

  /** `+3:20`, `−0:45`: the offset as hours and minutes, with a true minus. */
  const readout = $derived.by(() => {
    const sign = offset < 0 ? "−" : "+";
    const minutes = Math.abs(offset);
    return `${sign}${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
  });

  const reset = () => (offset = 0);
</script>

<!-- Pointer capture ends a drag even when it is released off the input. -->
<svelte:window
  onpointerup={() => (scrubbing = false)}
  onpointercancel={() => (scrubbing = false)}
/>

<div class="mx-auto flex w-full max-w-xl items-center gap-3 sm:gap-4">
  <span
    class="w-12 shrink-0 text-right font-bitter text-sm font-semibold text-muted tabular-nums transition-opacity"
    class:opacity-0={offset === 0}
    aria-hidden={offset === 0}>{readout}</span
  >

  <div class="relative h-8 min-w-0 flex-1">
    <!-- The track and its ticks are drawn under a transparent native range
         input, as the planner's slider is (HorizonTimeConverter.svelte), so
         dragging and keyboard steps stay the browser's own. They are inset
         by half the thumb, the span its centre actually travels. -->
    <div class="absolute inset-x-2.5 inset-y-0" aria-hidden="true">
      <div
        class="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-ink/25"
      ></div>
      {#each ticks as tick (tick.at)}
        <div
          class="absolute top-1/2 w-px -translate-x-1/2 -translate-y-1/2 {tick.now
            ? 'h-4 bg-ink/60'
            : tick.quarter
              ? 'h-2.5 bg-ink/35'
              : 'h-1.5 bg-ink/20'}"
          style:left="{tick.at}%"
        ></div>
      {/each}
    </div>
    <input
      type="range"
      class="scrubber absolute inset-0 w-full"
      min={-SPAN}
      max={SPAN}
      step="1"
      bind:value={offset}
      ondblclick={reset}
      onpointerdown={() => (scrubbing = true)}
      onkeydown={(e) => {
        if (e.key === "Escape") reset();
      }}
    />
  </div>

  <button
    type="button"
    class="grid size-8 shrink-0 place-items-center rounded-full text-muted transition-[opacity,color] hover:text-ink focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-0 dark:focus-visible:ring-gray-500"
    disabled={offset === 0}
    onclick={reset}
  >
    <RotateCcw size={16} />
  </button>
</div>

<style>
  /* Only the thumb is drawn by the input; its track is the line and ticks
     underneath, so the input's own track is made invisible in each engine. */
  .scrubber {
    appearance: none;
    background: transparent;
    cursor: grab;
    touch-action: pan-y;
  }
  .scrubber:active {
    cursor: grabbing;
  }
  .scrubber::-webkit-slider-runnable-track {
    background: transparent;
  }
  .scrubber::-moz-range-track {
    background: transparent;
  }
  .scrubber::-webkit-slider-thumb {
    appearance: none;
    width: 1.25rem;
    height: 1.25rem;
    border-radius: 9999px;
    background: #fffdf6;
    border: 1px solid rgb(0 0 0 / 0.12);
    box-shadow:
      0 4px 12px -4px rgb(30 20 10 / 0.45),
      0 1px 2px rgb(30 20 10 / 0.15);
  }
  .scrubber::-moz-range-thumb {
    width: 1.25rem;
    height: 1.25rem;
    border-radius: 9999px;
    background: #fffdf6;
    border: 1px solid rgb(0 0 0 / 0.12);
    box-shadow:
      0 4px 12px -4px rgb(30 20 10 / 0.45),
      0 1px 2px rgb(30 20 10 / 0.15);
  }
  .scrubber:focus-visible {
    outline: none;
  }
  .scrubber:focus-visible::-webkit-slider-thumb {
    outline: 2px solid rgb(156 163 175);
    outline-offset: 2px;
  }
  .scrubber:focus-visible::-moz-range-thumb {
    outline: 2px solid rgb(156 163 175);
    outline-offset: 2px;
  }
</style>
