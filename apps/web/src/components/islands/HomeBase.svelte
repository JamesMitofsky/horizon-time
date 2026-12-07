<script lang="ts" module>
  import type { HorizonCoordinates } from "@horizon-time/core";

  export interface HomeBasePerson {
    name: string;
    place: HorizonCoordinates;
  }
</script>

<script lang="ts">
  import { onMount } from "svelte";
  import { horizonPair, type HorizonPair } from "@/lib/horizon-pair";

  const { people }: { people: HomeBasePerson[] } = $props();

  let now = $state(new Date());

  /** Where the sun is on its circuit, as an angle on a circle cut by the
      horizon: up from the east (π) over to the west (0) through the day, on
      under the horizon back to the east (−π) through the night. Each phase
      fills its half, whatever its length, so sunrise is always on the left,
      sunset on the right and noon at the top. Counted between the two
      crossings bracketing now, the reading's and the flipside's, of which
      the earlier one names the phase. */
  function sunAngle({ reading, flipside }: HorizonPair): number {
    const [since, until] =
      reading.crossing < flipside.crossing
        ? [reading, flipside]
        : [flipside, reading];
    const start = since.crossing.getTime();
    const through =
      (now.getTime() - start) / (until.crossing.getTime() - start);
    return since.crossingKind === "sunrise"
      ? Math.PI * (1 - through)
      : -Math.PI * through;
  }

  const rows = $derived(
    people.map((person) => {
      const pair = horizonPair(now, person.place);
      return { name: person.name, pair, angle: pair && sunAngle(pair) };
    }),
  );

  /* Repaints when the first of the counts on screen next changes, as the now
     view does (HorizonNow.svelte): each ticks on the minute from or to its own
     crossing, so no one clock would do. Re-aimed each time rather than run as
     an interval, which would drift. */
  $effect(() => {
    const next = Math.min(
      ...rows.flatMap(({ pair }) =>
        pair
          ? [
              pair.reading.changesAt.getTime(),
              pair.flipside.changesAt.getTime(),
            ]
          : [],
      ),
      now.getTime() + 60 * 1000,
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

<!-- The sun's place in each day: the horizon as a line, the sun's circuit
     as a faint circle through it, and the sun on that circle, filled while
     it is up and hollow once it is down. -->
{#snippet sun(angle: number)}
  <svg viewBox="-12 -12 24 24" class="size-5 self-center text-ink">
    <circle r="8" fill="none" stroke="currentColor" stroke-opacity="0.3" />
    <line x1="-11" x2="11" stroke="currentColor" stroke-opacity="0.45" />
    <circle
      cx={8 * Math.cos(angle)}
      cy={-8 * Math.sin(angle)}
      r="2.75"
      fill={angle > 0 ? "currentColor" : "var(--color-background)"}
      stroke="currentColor"
      stroke-width="1.25"
    />
  </svg>
{/snippet}

<ul
  class="grid grid-cols-[auto_auto_auto] items-baseline gap-x-6 gap-y-5 sm:grid-cols-[auto_auto_auto_auto] sm:gap-x-8"
>
  {#each rows as { name, pair, angle } (name)}
    <li class="contents">
      {#if angle === null}
        <span></span>
      {:else}
        {@render sun(angle)}
      {/if}
      <span class="text-lg text-muted">{name}</span>
      {#if pair}
        <span
          class="font-bitter text-2xl font-semibold tracking-tight text-ink tabular-nums"
        >
          <time datetime={pair.reading.duration}>{pair.reading.display}</time>
          {pair.reading.label}
        </span>
        <span
          class="col-start-3 -mt-4 font-bitter text-base font-semibold tracking-tight text-muted tabular-nums sm:col-start-auto sm:mt-0"
        >
          <time datetime={pair.flipside.duration}>{pair.flipside.display}</time>
          {pair.flipside.label}
        </span>
      {:else}
        <span class="font-bitter text-2xl font-semibold text-ink sm:col-span-2"
          >—</span
        >
      {/if}
    </li>
  {/each}
</ul>
