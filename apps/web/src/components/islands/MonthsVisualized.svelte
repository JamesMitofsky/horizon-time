<script lang="ts">
  import { onMount } from "svelte";
  import { ViewerLocation } from "@/lib/viewer-location.svelte";
  import { drawLiveSky } from "@/lib/page-sky.svelte";
  import { sunWeeks } from "@/lib/sun-weeks";
  import { firstDayOfWeek } from "@/lib/week-start";
  import { zonedFields } from "@/lib/zoned-time";
  import PlaceLine from "@/components/islands/PlaceLine.svelte";
  import SunWeekRows from "@/components/islands/SunWeekRows.svelte";

  const MINUTE_MS = 60 * 1000;

  const here = new ViewerLocation();
  onMount(() => here.find());

  let now = $state(new Date());

  /* Now's sky, here, as on the page for now (HorizonNow.svelte): the sky the
     reader came from stays up while the place is still being looked for. */
  drawLiveSky(() =>
    here.place
      ? { at: now, place: here.place }
      : here.finding
        ? undefined
        : null,
  );

  const firstDay = firstDayOfWeek(
    new Intl.DateTimeFormat().resolvedOptions().locale,
  );

  /* Today on the wall where the sky is. A string, so the weeks below are
     worked out again only when the date itself turns over, not each time
     the clock ticks. */
  const today = $derived(zonedFields(now, here.timeZone).date);

  const weeks = $derived(
    here.place
      ? sunWeeks({
          today,
          place: here.place,
          timeZone: here.timeZone,
          firstDay,
        })
      : null,
  );

  /* The dot moves along the wave by the minute, and the weeks move on at
     midnight. Re-aimed at each wall-clock minute rather than run as an
     interval, which would drift, and caught up at once when a tab comes back
     from the background, where timers are throttled. */
  $effect(() => {
    const next = Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS + MINUTE_MS;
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

  /** Why there are no weeks, while there are none and the look for a place
      is over: the sun is only drawn under someone's sky. */
  const status = $derived(
    !here.place && !here.finding
      ? "The sun's days depend on where you are."
      : "",
  );
</script>

<div class="flex flex-col gap-8">
  <SunWeekRows {weeks} {now} timeZone={here.timeZone} />

  <div class="flex flex-col gap-2">
    {#if status}
      <p class="text-sm text-muted appear">{status}</p>
    {/if}
    <PlaceLine location={here} />
  </div>
</div>
