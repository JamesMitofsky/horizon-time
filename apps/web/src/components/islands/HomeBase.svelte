<script lang="ts" module>
  import type { HorizonCoordinates } from "@horizon-time/core";

  export interface HomeBasePerson {
    name: string;
    place: HorizonCoordinates;
  }
</script>

<script lang="ts">
  import { onMount } from "svelte";
  import { horizonPair } from "@/lib/horizon-pair";
  import HomeBaseCard from "@/components/islands/HomeBaseCard.svelte";
  import HomeBaseScrubber from "@/components/islands/HomeBaseScrubber.svelte";

  const { people }: { people: HomeBasePerson[] } = $props();

  const MINUTE_MS = 60 * 1000;

  let now = $state(new Date());

  /** How far from now, in minutes, the scrubber has moved every card, and
      whether it is being dragged. Offset rather than fixed, so a moment
      scrubbed to keeps moving with the clock, three hours from now staying
      three hours from now. */
  let offset = $state(0);
  let scrubbing = $state(false);

  const moment = $derived(new Date(now.getTime() + offset * MINUTE_MS));

  /* Repaints when the first of the counts on screen next changes, as the now
     view does (HorizonNow.svelte): each ticks on the minute from or to its own
     crossing, so no one clock would do. A minute at most, so the skies keep
     moving with the sun. Re-aimed each time rather than run as an interval,
     which would drift. The counts are the scrubbed moment's, which runs
     `offset` ahead of the clock, so each change is due that much sooner. */
  $effect(() => {
    const ahead = offset * MINUTE_MS;
    const next = Math.min(
      ...people.flatMap(({ place }) => {
        const pair = horizonPair(moment, place);
        return pair
          ? [
              pair.reading.changesAt.getTime() - ahead,
              pair.flipside.changesAt.getTime() - ahead,
            ]
          : [];
      }),
      now.getTime() + MINUTE_MS,
    );
    const timer = setTimeout(
      () => (now = new Date()),
      Math.max(0, next - Date.now()),
    );
    return () => clearTimeout(timer);
  });

  /* Background timers are throttled, so a tab coming back catches up at once. */
  onMount(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") now = new Date();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  });
</script>

<div class="mx-auto flex w-full max-w-6xl flex-col gap-6 sm:gap-8">
  <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
    {#each people as { name, place }, index (name)}
      <HomeBaseCard {name} {place} now={moment} {index} {scrubbing} />
    {/each}
  </div>

  <HomeBaseScrubber bind:offset bind:scrubbing />
</div>
