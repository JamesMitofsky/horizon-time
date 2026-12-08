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

  /** How many cards go in each row when a row holds at most `columns`: as
      few rows as that allows, as even as they can be, with the longer rows
      in the middle and the shorter at the ends, so seven across three
      columns go 2, 3, 2 rather than 3, 3, 1. A lone short row goes last. */
  function rowLengths(count: number, columns: number): number[] {
    const rows = Math.ceil(count / columns);
    const short = Math.floor(count / rows);
    const shortRows = rows - (count % rows);
    return Array.from({ length: rows }, (_, row) => {
      /* The short rows take the ends in turn, bottom first, top next. */
      const fromEnd = Math.min(row, rows - 1 - row);
      const atBottom = row >= rows - 1 - row;
      const rank = 2 * fromEnd + (atBottom ? 0 : 1);
      return rank < shortRows ? short : short + 1;
    });
  }

  /** The grid line each card starts at, in a grid of twice `columns` where
      each card spans two, so a short row can sit centered between the full
      ones, offset by half a card for each card it lacks. */
  function columnStarts(count: number, columns: number): number[] {
    return rowLengths(count, columns).flatMap((length) =>
      Array.from({ length }, (_, place) => columns - length + 2 * place + 1),
    );
  }

  const twoUp = $derived(columnStarts(people.length, 2));
  const threeUp = $derived(columnStarts(people.length, 3));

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
  <div class="grid grid-cols-1 gap-4 sm:grid-cols-4 sm:gap-5 lg:grid-cols-6">
    {#each people as { name, place }, index (name)}
      <div
        class="sm:col-span-2 sm:col-start-(--two-up) lg:col-start-(--three-up)"
        style:--two-up={twoUp[index]}
        style:--three-up={threeUp[index]}
      >
        <HomeBaseCard {name} {place} now={moment} {index} {scrubbing} />
      </div>
    {/each}
  </div>

  <HomeBaseScrubber bind:offset bind:scrubbing />
</div>
