<script lang="ts">
  import { onMount } from "svelte";
  import {
    daylightWithin,
    horizonTime,
    instantFromHorizonTimeWithin,
    type HorizonLabel,
  } from "@/lib/horizon-time";
  import {
    horizonMomentSearch,
    parseHorizonMoment,
  } from "@/lib/horizon-moment";
  import {
    zonedFields,
    zonedInstant,
    zonedNextMidnight,
  } from "@/lib/zoned-time";
  import { PLAN_PATH, SHARED_PATH } from "@/lib/routes";
  import { ViewerLocation } from "@/lib/viewer-location.svelte";
  import MonthCalendar from "@/components/islands/MonthCalendar.svelte";
  import PlaceLine from "@/components/islands/PlaceLine.svelte";
  import ShareButton from "@/components/islands/ShareButton.svelte";
  import Sky from "@/components/islands/Sky.svelte";

  const LABELS: HorizonLabel[] = ["pastrise", "tilset", "pastset", "tilrise"];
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
     the one a reload, or "Open in planner" on a shared moment, lands on. Read
     from the address here rather than on the server: the page is static, and
     the island renders only in the browser anyway. */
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
     stays blank (see `readout`) and its fields disabled until one arrives,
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
    if (
      !bounds ||
      !here.place ||
      !Number.isInteger(hours) ||
      !Number.isInteger(minutes) ||
      hours < 0 ||
      minutes < 0 ||
      minutes > 59
    ) {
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

  onMount(() => here.approximate());

  /** The moment the converter shows, or null while it shows nothing whole: a
      Horizon reading that failed to resolve leaves the last good instant
      standing, and the address bar with it, and a moment with no place is
      only half of one. */
  const shownMoment = $derived(
    instant && here.place && !(problem && source === "horizon")
      ? { at: instant, ...here.place, timeZone }
      : null,
  );

  /** The link the share button hands out: the moment's own page, which
      previews as its reading, rather than this one. */
  const shareUrl = $derived(
    shownMoment
      ? new URL(
          `${SHARED_PATH}?${horizonMomentSearch(shownMoment)}`,
          window.location.origin,
        ).href
      : null,
  );

  /* The address bar names the moment on screen, so a reload or Back lands on
     it — except while showing now, when it is left bare, so a reload opens on
     the new now rather than the minute the page was loaded in. Replaced rather
     than pushed, so dragging the slider isn't a hundred steps of Back.
     Debounced by the effect's own cleanup, because Safari throws once a page
     replaces its URL ~100 times in ten seconds, which one drag can reach. */
  $effect(() => {
    if (!shownMoment) return;
    const url = showingNow
      ? PLAN_PATH
      : `${PLAN_PATH}?${horizonMomentSearch(shownMoment)}`;
    const timer = setTimeout(
      () => history.replaceState(history.state, "", url),
      300,
    );
    return () => clearTimeout(timer);
  });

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

  const readout = $derived(
    !here.place || (problem && source === "local")
      ? "—"
      : `${hours}:${pad(minutes)} ${label}`,
  );
  const localReadout = $derived(
    instant && !(problem && source === "horizon")
      ? instant.toLocaleTimeString(undefined, {
          hour: "numeric",
          minute: "2-digit",
          timeZone,
        })
      : "—",
  );

  const field =
    "w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 tabular-nums focus:ring-2 focus:ring-gray-400 focus:outline-none disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:focus:ring-gray-500";
  const caption =
    "text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400";
  const card = (active: boolean) =>
    `flex flex-col gap-3 rounded-lg border px-4 py-4 transition-colors ${
      active
        ? "border-gray-400 bg-white dark:border-gray-500 dark:bg-gray-900"
        : "border-gray-200 bg-gray-50 dark:border-gray-800 dark:bg-gray-900/50"
    }`;
</script>

<!-- The sky of the moment being planned, not of now: it follows the slider
     and both cards. A Horizon reading that failed to resolve leaves the last
     good instant standing, and the sky with it. -->
<Sky at={instant} place={here.place} />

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
    <div
      class="relative h-4 text-xs text-gray-400 dark:text-gray-500"
      aria-hidden="true"
    >
      {#each ticks as tick, i (tick.hour)}
        <span
          class="absolute {i === 0 ? '' : '-translate-x-1/2'}"
          style:left="{tick.at}%">{tick.text}</span
        >
      {/each}
    </div>
  </div>

  <div class="grid gap-4 sm:grid-cols-2">
    <section class={card(source === "local")} aria-labelledby="ht-local">
      <div class="flex items-baseline justify-between gap-2">
        <h2 id="ht-local" class={caption}>Local Time</h2>
        <span class="truncate text-xs text-gray-400 dark:text-gray-500"
          >{timeZone}</span
        >
      </div>
      <p
        class="text-lg font-bold text-gray-900 tabular-nums dark:text-gray-100"
        aria-live="polite"
      >
        {localReadout}
      </p>
      <label class="flex flex-col gap-1">
        <span class="sr-only">Local time</span>
        <input
          type="time"
          class={field}
          value={instant ? toTimeValue(instant) : ""}
          oninput={(e) => {
            const match = /^(\d{2}):(\d{2})/.exec(e.currentTarget.value);
            if (!match) return;
            instant = atWallClock(+match[1], +match[2]);
            syncFromLocal();
          }}
        />
      </label>
    </section>

    <section class={card(source === "horizon")} aria-labelledby="ht-horizon">
      <h2 id="ht-horizon" class={caption}>Horizon Time</h2>
      <p
        class="text-lg font-bold text-gray-900 tabular-nums dark:text-gray-100"
        aria-live="polite"
      >
        {readout}
      </p>
      <div class="flex items-center gap-2">
        <label class="w-16 shrink-0">
          <span class="sr-only">Hours</span>
          <input
            type="number"
            inputmode="numeric"
            min="0"
            max="23"
            class={field}
            disabled={!here.place}
            value={here.place ? hours : ""}
            oninput={(e) => {
              hours = e.currentTarget.valueAsNumber;
              syncFromHorizon();
            }}
          />
        </label>
        <span class="text-gray-400" aria-hidden="true">:</span>
        <label class="w-16 shrink-0">
          <span class="sr-only">Minutes</span>
          <input
            type="number"
            inputmode="numeric"
            min="0"
            max="59"
            class={field}
            disabled={!here.place}
            value={here.place ? pad(minutes) : ""}
            oninput={(e) => {
              minutes = e.currentTarget.valueAsNumber;
              syncFromHorizon();
            }}
          />
        </label>
        <label class="min-w-0 flex-1">
          <span class="sr-only">Direction</span>
          <select
            class={field}
            disabled={!here.place}
            value={label}
            onchange={(e) => {
              label = e.currentTarget.value as HorizonLabel;
              syncFromHorizon();
            }}
          >
            {#each LABELS as option (option)}
              <option value={option}>{option}</option>
            {/each}
          </select>
        </label>
      </div>
    </section>
  </div>

  {#if problem}
    <p class="text-sm text-red-700 dark:text-red-400" role="status">
      {problem}
    </p>
  {/if}

  <PlaceLine location={here} />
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
