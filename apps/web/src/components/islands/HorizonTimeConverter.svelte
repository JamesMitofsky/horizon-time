<script lang="ts">
  import { onMount } from "svelte";
  import {
    daylightWithin,
    horizonCounterpart,
    horizonTime,
    instantFromHorizonTimeWithin,
    type HorizonLabel,
  } from "@horizon-time/core";
  import { readingText } from "@/lib/horizon-pair";
  import {
    horizonMomentSearch,
    parseHorizonMoment,
    type HorizonMoment,
  } from "@/lib/horizon-moment";
  import {
    zonedFields,
    zonedInstant,
    zonedNextMidnight,
  } from "@/lib/zoned-time";
  import { SHARED_PATH } from "@/lib/routes";
  import { ViewerLocation } from "@/lib/viewer-location.svelte";
  import MonthCalendar from "@/components/islands/MonthCalendar.svelte";
  import PlaceLine from "@/components/islands/PlaceLine.svelte";
  import HorizonTimeField from "@/components/islands/HorizonTimeField.svelte";
  import ShareButton from "@/components/islands/ShareButton.svelte";
  import OtherTimeZones from "@/components/islands/OtherTimeZones.svelte";
  import { drawLiveSky } from "@/lib/page-sky.svelte";

  const MINUTE_MS = 60 * 1000;

  const pad = (n: number) => String(n).padStart(2, "0");
  const floorToMinute = (d: Date) =>
    new Date(Math.floor(d.getTime() / MINUTE_MS) * MINUTE_MS);

  /* One date, shared by both sides: a Horizon reading is resolved to the
     instant it names on that date at the place, so the two sides always describe the
     same day. Within the day, each side keeps its own fields, and whichever was
     edited last is the source the other is recomputed from. Deriving both from
     one shared instant instead would rewrite the side being typed into:
     `9:00 pastrise` is a valid reading, but read back from its instant it
     becomes `3:20 tilset`. */
  let source = $state<"local" | "horizon">("local");

  /* The moment this page's own address names, to open on instead of now —
     the one a planner link carrying a moment, or a reload of one, lands on.
     Read from the address here rather than on the server: the page is static,
     and the island renders only in the browser anyway. */
  const opened = parseHorizonMoment(
    new URLSearchParams(window.location.search),
  );

  /* A moment brings its place with it: its Horizon reading is only the
     sender's if it is read under the sender's sky. */
  const here = new ViewerLocation({
    shared: opened ?? undefined,
    onchange: () => {
      /* A new place can bring a new zone, and in it the instant on screen may
         fall on another date: the instant is kept and its date re-read there,
         so the day and the slider describe the same moment as before. */
      if (instant) date = zonedFields(instant, timeZone).date;
      resync();
    },
  });

  /** The zone every wall-clock time here is read and written in — the
      place's, not the browser's, so the local side is the clock on the wall
      under the sky the Horizon side is read from. */
  const timeZone = $derived(here.timeZone);
  const toTimeValue = (d: Date) => zonedFields(d, timeZone).time;

  let date = $state("");
  /* The local side is held as an instant rather than an `HH:MM` string,
     because on the day clocks fall back that string names two moments: the
     slider has to be able to sit in either 1:30 AM. */
  let instant = $state<Date | null>(null);

  let label = $state<HorizonLabel>("pastrise");
  let hours = $state(0);
  let minutes = $state(0);

  /** Why the side not being edited could not be filled in, if it could not. */
  let problem = $state<string | null>(null);

  /** Midnight at the start of the shared date in the place's zone, and at
      the start of the next one — 23 or 25 hours apart across a DST change,
      not always 24. */
  const bounds = $derived.by((): { start: Date; end: Date } | null => {
    const start = zonedInstant(date, "00:00", timeZone);
    return start ? { start, end: zonedNextMidnight(start, timeZone) } : null;
  });

  /** A wall-clock time on the shared date, in the place's zone. */
  const atWallClock = (h: number, m: number): Date | null =>
    zonedInstant(date, `${pad(h)}:${pad(m)}`, timeZone);

  /* With no place known, the Horizon side has nothing to be read under: it
     stays blank (see `horizonResolved`) and its fields disabled until one arrives,
     when `here` resyncs. */
  function syncFromLocal() {
    source = "local";
    if (!instant || !here.place) {
      problem = null;
      return;
    }
    const time = horizonTime(instant, here.place);
    if (!time) {
      problem = "The sun doesn't cross the horizon here then.";
      return;
    }
    problem = null;
    label = time.label;
    hours = Math.floor(time.seconds / 3600);
    minutes = Math.floor(time.seconds / 60) % 60;
  }

  function syncFromHorizon() {
    source = "horizon";
    if (!bounds || !here.place) {
      problem = null;
      return;
    }
    const result = instantFromHorizonTimeWithin(
      label,
      hours * 3600 + minutes * 60,
      here.place,
      {
        ...bounds,
        // Where the reading matches twice on this date, stay with the time
        // already on screen rather than jumping to the other end of the day.
        near: instant ?? undefined,
        resolutionSeconds: 60,
      },
    );
    if ("miss" in result) {
      problem =
        result.miss === "outside"
          ? "Not on this date."
          : label === "pastrise" || label === "tilset"
            ? "Longer than the daytime."
            : "Longer than the night.";
      return;
    }
    problem = null;
    instant = result.instant;
  }

  const resync = () =>
    source === "local" ? syncFromLocal() : syncFromHorizon();

  function setDate(value: string) {
    // Carry the wall-clock time over to the new date, so the local side keeps
    // its time and a Horizon reading resolves near where it was.
    const previous = instant;
    date = value;
    if (previous)
      instant = zonedInstant(value, toTimeValue(previous), timeZone);
    resync();
  }

  /** The current minute, advanced by the timer in `onMount`. */
  let clock = $state(floorToMinute(new Date()));

  function setNow(minute = floorToMinute(new Date())) {
    clock = minute;
    date = zonedFields(minute, timeZone).date;
    instant = minute;
    syncFromLocal();
  }

  /* Whether the converter is showing the current minute. Compared against the
     instant rather than tracked as a flag, so landing on the current minute by
     hand counts too, and a Horizon reading that failed to resolve (leaving the
     local side blank) doesn't. */
  const showingNow = $derived(
    instant !== null &&
      // A Horizon reading can resolve to a moment partway through a minute.
      floorToMinute(instant).getTime() === clock.getTime() &&
      !(problem && source === "horizon"),
  );

  if (opened) {
    date = zonedFields(opened.at, timeZone).date;
    instant = opened.at;
    syncFromLocal();
  } else {
    setNow();
  }

  /* While the converter shows the current minute, it follows the clock, so a
     page left open stays on "now" instead of going stale a minute after load.
     Once the reader moves off the current minute, it stays where they put it.
     The timer re-aims at each minute boundary rather than using an interval,
     which would drift, and a tab coming back from the background catches up
     at once, since background timers are throttled. */
  onMount(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      clearTimeout(timer);
      const minute = floorToMinute(new Date());
      if (minute.getTime() !== clock.getTime()) {
        if (showingNow) setNow(minute);
        else clock = minute;
      }
      timer = setTimeout(tick, MINUTE_MS - (Date.now() % MINUTE_MS));
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") tick();
    };
    tick();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  });

  onMount(() => here.find());

  /* The sky of the moment being planned, not of now: it follows the slider
     and both cards. A Horizon reading that failed to resolve leaves the last
     good instant standing, and the sky with it. While the place is still
     being looked for, the sky the reader came from stays up — after the look
     is started above, since effects run in the order they are declared. */
  drawLiveSky(() =>
    instant && here.place
      ? { at: instant, place: here.place }
      : here.finding
        ? undefined
        : null,
  );

  /** The moment the converter shows, or null while it shows nothing whole: a
      Horizon reading that failed to resolve leaves the last good instant
      standing, and the share link with it, and a moment with no place is
      only half of one. */
  const shownMoment = $derived(
    instant && here.place && !(problem && source === "horizon")
      ? { at: instant, ...here.place, timeZone }
      : null,
  );

  /** The link a share button hands out: the moment's own page, which
      previews as its reading, rather than this one. */
  const shareUrlOf = (moment: HorizonMoment) =>
    new URL(
      `${SHARED_PATH}?${horizonMomentSearch(moment)}`,
      window.location.origin,
    ).href;
  const shareUrl = $derived(shownMoment ? shareUrlOf(shownMoment) : null);

  /** The link for one of the other zones: the same instant, with its
      Horizon reading taken where that zone was chosen and its wall-clock
      time read on that zone's clock, so whoever it is sent to sees the
      moment under their own sky as well as on their own clock. */
  const shareUrlAt = (other: Omit<HorizonMoment, "at">) =>
    shownMoment ? shareUrlOf({ ...other, at: shownMoment.at }) : null;

  /* The slider counts real minutes from local midnight, not wall-clock ones,
     so a 23- or 25-hour day is exactly as long as it really is. */
  const dayMinutes = $derived(
    bounds
      ? Math.round((bounds.end.getTime() - bounds.start.getTime()) / MINUTE_MS)
      : 24 * 60,
  );
  const sliderValue = $derived(
    bounds && instant
      ? Math.floor((instant.getTime() - bounds.start.getTime()) / MINUTE_MS)
      : 0,
  );

  /** Where an instant sits along the day, as a percentage of the track. */
  const along = (d: Date) =>
    bounds
      ? ((d.getTime() - bounds.start.getTime()) /
          (bounds.end.getTime() - bounds.start.getTime())) *
        100
      : 0;

  const daylight = $derived(
    bounds && here.place ? daylightWithin(bounds, here.place) : null,
  );

  const ticks = $derived(
    bounds
      ? [0, 6, 12, 18].map((h) => {
          const at = atWallClock(h, 0)!;
          return {
            hour: h,
            at: along(at),
            text: at.toLocaleTimeString(undefined, {
              hour: "numeric",
              timeZone,
            }),
          };
        })
      : [],
  );

  /* Whether each side holds a reading of the moment on screen. The side
     being edited always shows what was entered; the side computed from it
     goes blank when it can't be, rather than keep a stale reading that no
     longer matches the other. */
  const horizonResolved = $derived(
    !!here.place && !(problem && source === "local"),
  );
  const localResolved = $derived(
    !!instant && !(problem && source === "horizon"),
  );

  /** The other half of the reading in the Horizon field: the same moment
      counted from the other end of its phase. Of whatever the field holds,
      not of the reading `horizonTime` would choose, since a reading typed in
      needn't be that one: `9:00 pastrise` pairs with `3:20 tilset`, not with
      `9:00 pastrise` again. Null while either side is blank. */
  const counterpart = $derived(
    horizonResolved && localResolved && instant && here.place
      ? horizonCounterpart(label, instant, here.place)
      : null,
  );

  const readout = $derived(
    horizonResolved
      ? `${hours}:${pad(minutes)} ${label}` +
          (counterpart ? ` (${readingText(counterpart)})` : "")
      : "—",
  );
  const localReadout = $derived(
    localResolved && instant
      ? instant.toLocaleTimeString(undefined, {
          hour: "numeric",
          minute: "2-digit",
          timeZone,
        })
      : "—",
  );

  const caption = "text-xs font-semibold tracking-wide text-muted uppercase";
  /* Both sides are drawn alike, whichever was edited last: they are two
     readings of one moment, and neither outranks the other. Where the reader
     is typing shows in the focused field's ring. */
  const card =
    "flex flex-col gap-3 rounded-lg border border-gray-200 bg-white px-4 py-4 dark:border-gray-800 dark:bg-gray-900";
</script>

<div class="mx-auto flex max-w-2xl flex-col gap-4">
  <div
    class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"
  >
    <div class="min-w-0 sm:w-xs">
      <MonthCalendar
        value={date}
        today={zonedFields(clock, timeZone).date}
        onselect={setDate}
      />
    </div>
    <div class="self-end sm:self-start">
      <ShareButton url={shareUrl} title="A moment in Horizon Time" />
    </div>
  </div>

  <div class="flex flex-col gap-1">
    <!-- The track is drawn underneath a transparent native range input, so
         dragging, keyboard steps and screen-reader semantics stay the
         browser's own. -->
    <div class="relative h-8">
      <div
        class="absolute inset-x-0 top-1/2 h-3 -translate-y-1/2 overflow-hidden rounded-full {daylight
          ? 'bg-slate-300 dark:bg-slate-700'
          : 'bg-gray-200 dark:bg-gray-800'}"
        aria-hidden="true"
      >
        {#each daylight ?? [] as span (span.from.getTime())}
          <div
            class="absolute inset-y-0 bg-amber-200 dark:bg-amber-400/60"
            style:left="{along(span.from)}%"
            style:width="{along(span.to) - along(span.from)}%"
          ></div>
        {/each}
      </div>
      <input
        type="range"
        class="day-slider absolute inset-0 w-full"
        min="0"
        max={dayMinutes - 1}
        step="1"
        value={sliderValue}
        disabled={!bounds}
        aria-label="Time of day"
        aria-valuetext="{localReadout}, {readout}"
        oninput={(e) => {
          if (!bounds) return;
          instant = new Date(
            bounds.start.getTime() + e.currentTarget.valueAsNumber * MINUTE_MS,
          );
          syncFromLocal();
        }}
      />
    </div>
    <div class="relative h-4 text-xs text-faint" aria-hidden="true">
      {#each ticks as tick, i (tick.hour)}
        <span
          class="absolute {i === 0 ? '' : '-translate-x-1/2'}"
          style:left="{tick.at}%">{tick.text}</span
        >
      {/each}
    </div>
  </div>

  <div class="grid gap-4 sm:grid-cols-2">
    <section class={card} aria-labelledby="ht-local">
      <div class="flex items-baseline justify-between gap-2">
        <h2 id="ht-local" class={caption}>Local Time</h2>
        <span class="truncate text-xs text-faint">{timeZone}</span>
      </div>
      <label class="flex flex-col gap-1">
        <span class="sr-only">Local time</span>
        <!-- Typed in, segment by segment, with no picker: Chromium's clock
             button, the one engine that draws one, is hidden. The native
             appearance is dropped because iOS Safari themes a time input
             with a minimum width of its own, which outlasts `w-full` and
             pushes the field past its card on a narrow screen. -->
        <input
          type="time"
          class="field appearance-none [&::-webkit-calendar-picker-indicator]:hidden"
          value={localResolved && instant ? toTimeValue(instant) : ""}
          oninput={(e) => {
            const match = /^(\d{2}):(\d{2})/.exec(e.currentTarget.value);
            if (!match) return;
            instant = atWallClock(+match[1], +match[2]);
            syncFromLocal();
          }}
        />
      </label>
    </section>

    <section class={card} aria-labelledby="ht-horizon">
      <h2 id="ht-horizon" class={caption}>Horizon Time</h2>
      <HorizonTimeField
        labelledby="ht-horizon"
        disabled={!here.place}
        value={horizonResolved ? { hours, minutes, label } : null}
        onchange={(reading) => {
          ({ hours, minutes, label } = reading);
          syncFromHorizon();
        }}
      />
      <!-- A line held open while there's no other half, so the card keeps
           its height as the reading comes and goes. -->
      <p class="text-sm text-muted tabular-nums">
        {counterpart ? readingText(counterpart) : "\u00a0"}
      </p>
    </section>
  </div>

  <!-- What an edit converted to, for a screen reader: the fields themselves
       announce only when focused, so the side not being edited says its new
       reading here. -->
  <p class="sr-only" aria-live="polite">
    {source === "local"
      ? `Horizon Time ${readout}`
      : `Local Time ${localReadout}` +
        (counterpart ? `. Also ${readingText(counterpart)}` : "")}
  </p>

  {#if problem}
    <p class="text-sm text-red-700 dark:text-red-400" role="status">
      {problem}
    </p>
  {/if}

  <PlaceLine location={here} />

  <OtherTimeZones
    at={localResolved ? instant : null}
    {date}
    place={here.place}
    homeZone={timeZone}
    shareUrl={shareUrlAt}
  />
</div>

<style>
  /* Only the thumb is drawn by the input; its track is the daylight strip
     underneath, so the input's own track is made invisible in each engine. */
  .day-slider {
    appearance: none;
    background: transparent;
    cursor: pointer;
  }
  .day-slider:disabled {
    cursor: default;
  }
  .day-slider::-webkit-slider-runnable-track {
    background: transparent;
  }
  .day-slider::-moz-range-track {
    background: transparent;
  }
  .day-slider::-webkit-slider-thumb {
    appearance: none;
    width: 1.25rem;
    height: 1.25rem;
    border-radius: 9999px;
    background: white;
    border: 2px solid rgb(75 85 99);
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.25);
  }
  .day-slider::-moz-range-thumb {
    width: 1.25rem;
    height: 1.25rem;
    border-radius: 9999px;
    background: white;
    border: 2px solid rgb(75 85 99);
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.25);
  }
  .day-slider:focus-visible {
    outline: none;
  }
  .day-slider:focus-visible::-webkit-slider-thumb {
    outline: 2px solid rgb(156 163 175);
    outline-offset: 2px;
  }
  .day-slider:focus-visible::-moz-range-thumb {
    outline: 2px solid rgb(156 163 175);
    outline-offset: 2px;
  }
</style>
