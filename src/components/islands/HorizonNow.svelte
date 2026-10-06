<script lang="ts">
  import { onMount } from "svelte";
  import { horizonTime, type HorizonCrossing } from "@/lib/horizon-time";
  import { NOW_PATH } from "@/lib/routes";
  import { ViewerLocation } from "@/lib/viewer-location.svelte";
  import PlaceLine from "@/components/islands/PlaceLine.svelte";
  import ShareButton from "@/components/islands/ShareButton.svelte";
  import Sky from "@/components/islands/Sky.svelte";

  const MINUTE_MS = 60 * 1000;
  const CROSSING_NAMES: Record<HorizonCrossing, string> = {
    sunrise: "Sunrise",
    sunset: "Sunset",
  };

  const here = new ViewerLocation();
  onMount(() => here.approximate());

  let now = $state(new Date());

  /* Null both with no place to read under and where the sun doesn't cross
     the horizon there now; `crossingLine` tells the two apart. */
  const time = $derived(here.place ? horizonTime(now, here.place) : null);

  /* Repaints when either reading on screen next changes, and only then: the
     Horizon reading ticks on the minute measured from or to its crossing,
     which is not the wall-clock minute, so neither clock alone would do. The
     timer is re-aimed each time rather than run as an interval, which would
     drift, and a tab coming back from the background catches up at once,
     since background timers are throttled. Re-aimed when the place changes
     too, since that moves the Horizon reading's own tick. */
  $effect(() => {
    const nextWallMinute =
      Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS + MINUTE_MS;
    const next = Math.min(
      nextWallMinute,
      time?.changesAt.getTime() ?? nextWallMinute,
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

  /** The crossing the reading counts from or to, named with its wall-clock
      time: `Sunset at 7:11 PM`. The direction is left to the label, which
      already says it — `til` or `past`. With no place yet, says
      what the reading is waiting on, though not while the IP guess is still
      out, which usually supplies one a moment later. */
  const crossingLine = $derived(
    time
      ? `${CROSSING_NAMES[time.crossingKind]} at ${clockTime(time.crossing)}`
      : here.place
        ? "The sun doesn't cross the horizon here now."
        : here.approximating
          ? ""
          : "Horizon Time depends on where you are.",
  );

  const shareUrl = new URL(NOW_PATH, window.location.origin).href;
</script>

<Sky at={now} place={here.place} />

<div class="flex flex-col gap-6">
  <div class="flex flex-col gap-2">
    <p
      class="font-bitter text-5xl font-semibold tracking-tight text-gray-900 tabular-nums md:text-6xl dark:text-gray-100"
    >
      {#if time}
        <time datetime={time.duration}>{time.display}</time>
        <span class="text-gray-500 dark:text-gray-400">{time.label}</span>
      {:else}
        —
      {/if}
    </p>
    <!-- min-h holds the line's height while it is empty, so the page doesn't
         shift when the reading arrives. -->
    <p class="min-h-5 text-sm text-gray-500 dark:text-gray-400">
      {crossingLine}
    </p>
  </div>

  <div class="flex items-baseline gap-2">
    <span
      class="text-lg font-bold text-gray-900 tabular-nums dark:text-gray-100"
      >{clockTime(now)}</span
    >
    <span class="truncate text-xs text-gray-400 dark:text-gray-500"
      >{here.timeZone}</span
    >
  </div>

  <div class="flex flex-wrap items-center justify-between gap-3">
    <PlaceLine location={here} />
    <ShareButton url={shareUrl} title="Horizon Time" />
  </div>
</div>
