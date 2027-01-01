<!--
  The planner's shape before it has mounted, rendered on the server as its
  island's fallback (HorizonTimeConverter.astro), so the page is laid out
  from its first paint and the planner takes its place without moving
  anything. The planner itself is `client:only`, since it opens on the
  reader's moment in the reader's zone, neither of which the server knows.

  Kept to the planner's own markup (HorizonTimeConverter.svelte), or the swap
  shows: the day's track with no daylight on it and no ticks under it, and
  the clock card drawn by the clock itself, pending (ZoneClock), with the
  share button as the planner has it while there is nothing to share. The
  slider's thumb is left out, since where it sits is the reader's time.
-->
<script lang="ts">
  import ShareButton from "@/components/islands/ShareButton.svelte";
  import ZoneClock, {
    type ClockView,
  } from "@/components/islands/ZoneClock.svelte";

  const view: ClockView = {
    name: "",
    located: null,
    detail: "",
    time: "",
    timeText: "—",
    date: "",
    reading: null,
    readingText: "—",
    counterpart: null,
    readingDisabled: true,
    note: null,
  };

  const ignore = () => {};
</script>

<div class="mx-auto flex w-full max-w-2xl flex-col gap-4" aria-busy="true">
  <div class="flex flex-col gap-1">
    <div class="relative h-8">
      <div
        class="absolute inset-x-0 top-1/2 h-3 -translate-y-1/2 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-800"
        aria-hidden="true"
      ></div>
    </div>
    <div class="relative h-4 text-xs text-faint" aria-hidden="true"></div>
  </div>

  <ZoneClock {view} ontime={ignore} onreading={ignore} pending>
    {#snippet calendar()}{/snippet}
    {#snippet citySearch()}{/snippet}
    {#snippet actions()}
      <ShareButton url={null} name="Share" iconOnly />
    {/snippet}
  </ZoneClock>
</div>
