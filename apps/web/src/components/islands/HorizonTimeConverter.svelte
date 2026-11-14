<script lang="ts">
  import { onMount } from "svelte";
  import {
    daylightWithin,
    horizonCounterpart,
    horizonTime,
    instantFromHorizonTimeWithin,
  } from "@horizon-time/core";
  import { readingText } from "@/lib/horizon-pair";
  import {
    horizonMomentSearch,
    parseHorizonMoment,
    type HorizonMoment,
  } from "@/lib/horizon-moment";
  import {
    gmtOffsetName,
    zonedFields,
    zonedInstant,
    zonedNextMidnight,
  } from "@/lib/zoned-time";
  import { clockDifference, dayShift } from "@/lib/zone-difference";
  import { clockName, timeZoneName } from "@/lib/time-zone-name";
  import { cityRegion, type City } from "@/lib/city";
  import { formatPlace } from "@/lib/coordinates";
  import { daylightDifference, daylightOn } from "@/lib/daylight";
  import { afterPageLoad } from "@/lib/after-page-load";
  import type { CityIndex } from "@/lib/cities";
  import { SHARED_PATH } from "@/lib/routes";
  import { ViewerLocation } from "@/lib/viewer-location.svelte";
  import { seasonMarksAround } from "@/lib/season-marks";
  import MonthCalendar from "@/components/islands/MonthCalendar.svelte";
  import PlaceLine from "@/components/islands/PlaceLine.svelte";
  import ShareButton from "@/components/islands/ShareButton.svelte";
  import OtherTimeZones from "@/components/islands/OtherTimeZones.svelte";
  import ZoneClock, {
    type Clock,
    type ClockReading,
    type ClockView,
  } from "@/components/islands/ZoneClock.svelte";
  import { drawLiveSky } from "@/lib/page-sky.svelte";

  const MINUTE_MS = 60 * 1000;

  const pad = (n: number) => String(n).padStart(2, "0");
  const floorToMinute = (d: Date) =>
    new Date(Math.floor(d.getTime() / MINUTE_MS) * MINUTE_MS);

  /* One instant, shown on every clock: each reads it as a wall-clock time
     in its zone and as a Horizon reading under its place's sky. Any clock
     can set it, from either side, and the side edited last is the source
     the rest are recomputed from. A Horizon reading typed in is held as
     typed rather than read back from the instant it resolves to, which
     would rewrite it under the reader's hands: `9:00 pastrise` is a valid
     reading, but read back from its instant it becomes `3:20 tilset`. */
  let source = $state.raw<
    | { clock: Clock; side: "local" }
    | { clock: Clock; side: "horizon"; reading: ClockReading }
    // A placeholder until the moment is set, from the planner's own clock,
    // further down.
  >({ clock: { id: null, zone: "", place: null, city: null }, side: "local" });

  /** Why the reading typed into the source could not be resolved, if it
      could not. While it stands, the instant is the last one that did, and
      no other clock reads it. */
  let problem = $state<string | null>(null);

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
         so the day and the slider describe the same moment as before. A
         reading typed into the planner's own clock was typed under the old
         place's sky, so it is resolved again under the new one. */
      if (instant) date = zonedFields(instant, timeZone).date;
      if (source.clock.id === null) resolveTyped(bounds);
    },
  });

  /** The zone the planner's own wall-clock times are read and written in —
      the place's, not the browser's, so its clock is the one on the wall
      under the sky its Horizon reading is taken from. */
  const timeZone = $derived(here.timeZone);
  const toTimeValue = (d: Date) => zonedFields(d, timeZone).time;

  /* The world's cities, fetched once the page has loaded (lib/cities), to
     name the planner's own place by the city it is in. Until they come, or
     if they don't, its clock is named for its zone. */
  let cities = $state.raw<{
    index: CityIndex;
    near: typeof import("@/lib/cities").cityNear;
  } | null>(null);
  onMount(() =>
    afterPageLoad(() => {
      void import("@/lib/cities")
        .then(async ({ loadCities, cityNear }) => {
          cities = { index: await loadCities(), near: cityNear };
        })
        .catch(() => {});
    }),
  );
  const homeCity = $derived<City | null>(
    cities && here.place ? cities.near(cities.index, here.place) : null,
  );

  /** The planner's own clock, live: its place and zone follow `here`. */
  const homeClock = $derived<Clock>({
    id: null,
    zone: timeZone,
    place: here.place,
    city: homeCity,
  });
  /** What a clock is called: the city it is in, or, at a place no city is
      near, that place's coordinates. A clock's zone names it only while it
      has no place at all, as a zone kept by name alone does until the
      cities place it; at a place, the city in the zone's name may be nowhere
      near the sky its reading is taken under. */
  const nameOf = ({ city, place, zone }: Clock) =>
    city?.name ?? (place ? formatPlace(place) : timeZoneName(zone));

  /** What the planner's own clock is called, for the others to be told
      against. */
  const homeName = $derived(nameOf(homeClock));

  /** The planner's own daylight, sunrise to sunset on its date at its place,
      which every other clock's is told against. */
  const homeDaylight = $derived(
    here.place ? daylightOn(date, here.place) : null,
  );
  /** A clock as it stands now. A source is held as the clock it was when it
      was edited, and the planner's own may have moved since. */
  const live = (clock: Clock) => (clock.id === null ? homeClock : clock);

  /** The planner's date, as `YYYY-MM-DD` in its own zone: the calendar's,
      and the day the slider spans. */
  let date = $state("");
  /** The equinoxes and solstices around the planner's date, on the dates
      they fall on in its zone, named for its place's hemisphere. Worked out
      again only when the year, zone or hemisphere changes. */
  const seasonYear = $derived(Number(date.slice(0, 4)));
  const latitude = $derived(here.place?.latitude ?? null);
  const seasonMarks = $derived(
    seasonMarksAround(seasonYear, timeZone, latitude),
  );
  /* Held as an instant rather than an `HH:MM` string, because on the day
     clocks fall back that string names two moments: the slider has to be
     able to sit in either 1:30 AM. */
  let instant = $state<Date | null>(null);

  /** Midnight at the start of a date in a zone, and at the start of the next
      one — 23 or 25 hours apart across a DST change, not always 24. */
  const dayBounds = (day: string, zone: string) => {
    const start = zonedInstant(day, "00:00", zone);
    return start ? { start, end: zonedNextMidnight(start, zone) } : null;
  };
  const bounds = $derived(dayBounds(date, timeZone));

  /** A clock's own date: the one the moment falls on there. */
  const dateOn = (clock: Clock) =>
    clock.id === null || !instant
      ? date
      : zonedFields(instant, clock.zone).date;

  /** Moves the moment to `at`, and the planner's date with it, since a time
      set on another clock can fall on another date here. */
  function moveTo(at: Date) {
    instant = at;
    date = zonedFields(at, timeZone).date;
  }

  /** A wall-clock time typed into a clock: that time on that clock's own
      date, so a clock other than the planner's is set by its own day, as its
      reader would read it. */
  function setTime(clock: Clock, time: string) {
    const at = zonedInstant(dateOn(clock), time, clock.zone);
    if (!at) return;
    source = { clock, side: "local" };
    problem = null;
    moveTo(at);
  }

  /** A Horizon reading typed into a clock, resolved on that clock's own
      date. */
  function setReading(clock: Clock, reading: ClockReading) {
    source = { clock, side: "horizon", reading };
    resolveTyped(dayBounds(dateOn(clock), clock.zone));
  }

  /** Resolves the reading typed into the source, if it is one, within a day:
      the clock's own on an edit, the planner's when the calendar moves. With
      no place to read the sky at, the reading stays as typed and nothing
      moves (the field is shut until there is one). */
  function resolveTyped(within: { start: Date; end: Date } | null) {
    if (source.side !== "horizon") return;
    const { label, hours, minutes } = source.reading;
    const { place } = live(source.clock);
    if (!within || !place) {
      problem = null;
      return;
    }
    const result = instantFromHorizonTimeWithin(
      label,
      hours * 3600 + minutes * 60,
      place,
      {
        ...within,
        // Where the reading matches twice in the day, stay with the time
        // already on screen rather than jumping to the other end of it.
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
    moveTo(result.instant);
  }

  /** Sets the moment from the planner's own clock, as the slider and the
      minute timer do. */
  function setFromHome(at: Date | null) {
    source = { clock: homeClock, side: "local" };
    problem = null;
    instant = at;
  }

  function setDate(value: string) {
    // Carry the planner's wall-clock time over to the new date, so its clock
    // keeps its time and a typed reading resolves near where it was — within
    // the date picked, whichever clock it was typed into, so the calendar
    // lands where it was pressed.
    const previous = instant;
    date = value;
    if (previous)
      instant = zonedInstant(value, toTimeValue(previous), timeZone);
    resolveTyped(bounds);
  }

  /** A zone taken off the planner. Were it the source, the moment would be
      left with nothing to follow, so it falls back to the planner's own
      clock, at the last instant that resolved. */
  function forget(zone: string) {
    if (source.clock.id === zone) setFromHome(instant);
  }

  /** The current minute, advanced by the timer in `onMount`. */
  let currentMinute = $state(floorToMinute(new Date()));

  function setNow(minute = floorToMinute(new Date())) {
    currentMinute = minute;
    date = zonedFields(minute, timeZone).date;
    setFromHome(minute);
  }

  /** Whether the instant is stale: a typed reading failed to resolve, so the
      instant is the last one that did, and no clock but the source reads it. */
  const stale = $derived(problem !== null && source.side === "horizon");

  /* Whether the converter is showing the current minute. Compared against the
     instant rather than tracked as a flag, so landing on the current minute by
     hand, on any clock, counts too, and a Horizon reading that failed to
     resolve (leaving the clocks blank) doesn't. */
  const showingNow = $derived(
    instant !== null &&
      // A Horizon reading can resolve to a moment partway through a minute.
      floorToMinute(instant).getTime() === currentMinute.getTime() &&
      !stale,
  );

  if (opened) {
    date = zonedFields(opened.at, timeZone).date;
    setFromHome(opened.at);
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
      if (minute.getTime() !== currentMinute.getTime()) {
        if (showingNow) setNow(minute);
        else currentMinute = minute;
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
     and every clock. A Horizon reading that failed to resolve leaves the last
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
    instant && here.place && !stale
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
          const at = zonedInstant(date, `${pad(h)}:00`, timeZone)!;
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

  /** How the moment reads on a clock. A clock whose reading was typed in
      shows it as typed; every other side is read from the instant, and goes
      blank when it can't be, rather than keep a stale reading that no longer
      matches the rest. */
  /** How much more or less daylight a clock's place has than the
      planner's, on the date the moment falls on there; null where either
      is unknown, or the sun doesn't both rise and set there that day. */
  function daylightAgainstHome(clock: Clock, clockDate: string) {
    const there = clock.place ? daylightOn(clockDate, clock.place) : null;
    return there !== null && homeDaylight !== null
      ? daylightDifference(there, homeDaylight, homeName)
      : null;
  }

  function viewOf(clock: Clock): ClockView {
    const home = clock.id === null;
    const typed =
      source.side === "horizon" && source.clock.id === clock.id
        ? source.reading
        : null;
    const at = stale ? null : instant;

    let reading = typed;
    let note = typed ? problem : null;
    if (!typed && at && clock.place) {
      const time = horizonTime(at, clock.place);
      if (time)
        reading = {
          label: time.label,
          hours: Math.floor(time.seconds / 3600),
          minutes: Math.floor(time.seconds / 60) % 60,
        };
      else note = "The sun doesn't cross the horizon here then.";
    }
    /* The other half of whatever the field holds, not of the reading
       `horizonTime` would choose, since a reading typed in needn't be that
       one: `9:00 pastrise` pairs with `3:20 tilset`, not with `9:00
       pastrise` again. */
    const counterpart =
      reading && at && clock.place
        ? horizonCounterpart(reading.label, at, clock.place)
        : null;

    const fields = at ? zonedFields(at, clock.zone) : null;
    /* Offsets are told at the moment on screen, or the last one that
       resolved, since daylight saving moves them. */
    const offsetAt = instant ?? currentMinute;
    const offset = gmtOffsetName(offsetAt, clock.zone);
    return {
      name: nameOf(clock),
      detail: [
        clock.city && cityRegion(clock.city),
        clockName(clock.zone, offsetAt, offset),
        !home && clockDifference(offsetAt, clock.zone, timeZone, homeName),
        !home && daylightAgainstHome(clock, fields?.date ?? date),
      ]
        .filter(Boolean)
        .join(" · "),
      time: fields?.time ?? "",
      timeText: at
        ? at.toLocaleTimeString(undefined, {
            hour: "numeric",
            minute: "2-digit",
            timeZone: clock.zone,
          })
        : "—",
      date: at
        ? at.toLocaleDateString(undefined, {
            weekday: "short",
            month: "short",
            day: "numeric",
            timeZone: clock.zone,
          })
        : null,
      shift: !home && fields ? dayShift(fields.date, date) : null,
      reading,
      readingText: reading
        ? `${reading.hours}:${pad(reading.minutes)} ${reading.label}`
        : "—",
      counterpart: counterpart ? readingText(counterpart) : null,
      readingDisabled: !clock.place,
      note,
    };
  }

  const homeView = $derived(viewOf(homeClock));

  /** A clock's Horizon reading with its other half, as said aloud. */
  const spoken = (view: ClockView) =>
    view.readingText + (view.counterpart ? ` (${view.counterpart})` : "");

  /* What an edit converted to, for a screen reader: the fields themselves
     announce only when focused, so the side not being edited says its new
     reading here, and an edit on another clock says the planner's own. */
  const announcement = $derived.by(() => {
    const view = viewOf(live(source.clock));
    const own =
      source.side === "local"
        ? `Horizon Time ${spoken(view)}`
        : `Local Time ${view.timeText}` +
          (view.counterpart ? `. Also ${view.counterpart}` : "");
    return source.clock.id === null
      ? own
      : `${own}. In ${homeView.name}, ${homeView.timeText}, ${spoken(homeView)}`;
  });
</script>

<div class="mx-auto flex w-full max-w-2xl flex-col gap-4">
  <div class="min-w-0 sm:w-xs">
    <MonthCalendar
      value={date}
      marks={seasonMarks}
      today={zonedFields(currentMinute, timeZone).date}
      onselect={setDate}
    />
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
        aria-valuetext="{homeView.timeText}, {spoken(homeView)}"
        oninput={(e) => {
          if (!bounds) return;
          setFromHome(
            new Date(
              bounds.start.getTime() +
                e.currentTarget.valueAsNumber * MINUTE_MS,
            ),
          );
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

  <!-- The planner's own clock, drawn as every added zone's is: the
       calendar and the slider follow it, but any clock sets the moment. -->
  <ZoneClock
    view={homeView}
    ontime={(time) => setTime(homeClock, time)}
    onreading={(reading) => setReading(homeClock, reading)}
  >
    {#snippet actions()}
      <ShareButton
        url={shareUrl}
        title="A moment in Horizon Time"
        name="Share for {homeView.name}"
      />
    {/snippet}
    {#snippet footer()}
      <PlaceLine location={here} />
    {/snippet}
  </ZoneClock>

  <p class="sr-only" aria-live="polite">{announcement}</p>

  <OtherTimeZones
    at={stale ? null : instant}
    {date}
    view={viewOf}
    ontime={setTime}
    onreading={setReading}
    onremove={forget}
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
