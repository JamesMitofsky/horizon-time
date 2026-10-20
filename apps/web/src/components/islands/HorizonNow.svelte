<script lang="ts">
  import { onMount } from "svelte";
  import { horizonPair } from "@/lib/horizon-pair";
  import { ViewerLocation } from "@/lib/viewer-location.svelte";
  import PlaceLine from "@/components/islands/PlaceLine.svelte";
  import ReadingPending from "@/components/islands/ReadingPending.svelte";
  import { drawLiveSky } from "@/lib/page-sky.svelte";

  const MINUTE_MS = 60 * 1000;

  const here = new ViewerLocation();
  onMount(() => here.find());

  let now = $state(new Date());

  /* Now's sky, here. While the place is still being looked for, the sky the
     reader came from stays up. After the look is started above: effects run
     in the order they are declared, so this one never sees the place unknown
     with no look out yet. */
  drawLiveSky(() =>
    here.place
      ? { at: now, place: here.place }
      : here.finding
        ? undefined
        : null,
  );

  /* The reading and its flipside. Null both with no place to read under and
     where the sun doesn't cross the horizon there now; `status` tells the two
     apart. */
  const pair = $derived(here.place ? horizonPair(now, here.place) : null);

  /** Whether a reading is still on its way: no place yet, but the quiet look
      for one is out. Drawn as the reading's shape (ReadingPending), as the
      page's own fallback drew it before this island mounted, so nothing
      changes until the reading itself comes. */
  const pending = $derived(!here.place && here.finding);

  /* Repaints when any reading on screen next changes, and only then: each
     Horizon count ticks on the minute measured from or to its own crossing,
     and the reading's and the flipside's are different crossings, neither
     of them the wall-clock minute, so no one clock would do. The timer is
     re-aimed each time rather than run as an interval, which would drift,
     and a tab coming back from the background catches up at once, since
     background timers are throttled. Re-aimed when the place changes too,
     since that moves the Horizon counts' own ticks. */
  $effect(() => {
    const nextWallMinute =
      Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS + MINUTE_MS;
    const next = Math.min(
      nextWallMinute,
      pair?.reading.changesAt.getTime() ?? nextWallMinute,
      pair?.flipside.changesAt.getTime() ?? nextWallMinute,
    );
    const timer = setTimeout(
      () => (now = new Date()),
      Math.max(0, next - Date.now()),
    );
    return () => clearTimeout(timer);
  });

  onMount(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") now = new Date();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  });

  /* In the place's zone rather than the browser's, so the clock is the one
     on the wall under the sky being read. */
  const clockTime = (at: Date) =>
    at.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
      timeZone: here.timeZone,
    });

  /** What the reading is waiting on while there is none: a place, or a sun
      that crosses the horizon there now. Nothing while the quiet look for a
      place is still out, which usually supplies one a moment later, and
      nothing once there is a reading, which speaks for itself. */
  const status = $derived(
    pair
      ? ""
      : here.place
        ? "The sun doesn't cross the horizon here now."
        : here.finding
          ? ""
          : "Horizon Time depends on where you are.",
  );
</script>

<div class="flex flex-col gap-6">
  <div class="flex flex-col gap-2">
    <!-- The reading's shape stays under the reading, in the same cell, so the
         one fades out as the other fades in (`appear`, global.css). The label
         is a line of its own on a phone, whatever the digits: inline, a
         two-digit hour wrapped it and a one-digit hour didn't, and the page
         moved by a line when the reading came. The flipside follows in a
         line of its own, smaller and in the label's grey, as the widget sets
         it, with a shape of its own until it comes; it stays on one line
         whatever the width. The same markup as the page's fallback
         (HorizonNow.astro) and the shared moment's reading (shared.astro):
         change one and the others. -->
    <p
      class="grid font-bitter text-5xl font-semibold tracking-tight text-gray-900 tabular-nums md:text-6xl dark:text-gray-100"
    >
      <span
        class="col-start-1 row-start-1 transition-opacity duration-500 ease-out motion-reduce:transition-none"
        class:opacity-0={!pending}
      >
        <ReadingPending />
      </span>
      {#if pair}
        <span class="col-start-1 row-start-1 appear">
          <time datetime={pair.reading.duration}>{pair.reading.display}</time>
          <span class="block text-muted sm:inline">{pair.reading.label}</span>
        </span>
      {:else if pending}
        <span class="sr-only">Reading…</span>
      {:else}
        <span class="col-start-1 row-start-1 appear">—</span>
      {/if}
    </p>
    <!-- Gone with the dash, which has no other half; the status line says
         why there is none. -->
    {#if pair || pending}
      <p
        class="grid font-bitter text-xl font-semibold tracking-tight text-muted tabular-nums md:text-2xl"
      >
        <span
          class="col-start-1 row-start-1 transition-opacity duration-500 ease-out motion-reduce:transition-none"
          class:opacity-0={!pending}
        >
          <ReadingPending stacked={false} />
        </span>
        {#if pair}
          <span class="col-start-1 row-start-1 appear">
            <time datetime={pair.flipside.duration}
              >{pair.flipside.display}</time
            >
            {pair.flipside.label}
          </span>
        {/if}
      </p>
    {/if}
    {#if status}
      <p class="text-sm text-muted appear">{status}</p>
    {/if}
  </div>

  <!-- Blank before the island mounts (HorizonNow.astro), so the clock fades
       in as the island does. -->
  <div class="flex items-baseline gap-2">
    <span
      class="text-lg font-bold text-gray-900 tabular-nums appear dark:text-gray-100"
      >{clockTime(now)}</span
    >
    <span class="truncate text-xs text-faint appear">{here.timeZone}</span>
  </div>

  <PlaceLine location={here} />
</div>
