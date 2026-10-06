<script lang="ts">
  import { onMount } from "svelte";
  import { horizonTime } from "@/lib/horizon-time";
  import { NOW_PATH } from "@/lib/routes";
  import { ViewerLocation } from "@/lib/viewer-location.svelte";
  import PlaceLine from "@/components/islands/PlaceLine.svelte";
  import ShareButton from "@/components/islands/ShareButton.svelte";

  const MINUTE_MS = 60 * 1000;
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const here = new ViewerLocation();
  onMount(() => here.approximate());

  let now = $state(new Date());

  const time = $derived(
    horizonTime(now, { latitude: here.latitude, longitude: here.longitude }),
  );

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

  const clockTime = (at: Date) =>
    at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

  /** The crossing the reading counts from or to, named in words with its
      wall-clock time — what the label abbreviates. */
  const crossingLine = $derived(
    time
      ? `${time.direction === "elapsed" ? "Since" : "Until"} ${time.crossingKind} at ${clockTime(time.crossing)}`
      : "The sun doesn't cross the horizon here now.",
  );

  const shareUrl = new URL(NOW_PATH, window.location.origin).href;
</script>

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
    <p class="text-sm text-gray-500 dark:text-gray-400">{crossingLine}</p>
  </div>

  <div class="flex items-baseline gap-2">
    <span
      class="text-lg font-bold text-gray-900 tabular-nums dark:text-gray-100"
      >{clockTime(now)}</span
    >
    <span class="truncate text-xs text-gray-400 dark:text-gray-500"
      >{timeZone}</span
    >
  </div>

  <div class="flex flex-wrap items-center justify-between gap-3">
    <PlaceLine location={here} />
    <ShareButton url={shareUrl} title="Horizon Time" />
  </div>
</div>
