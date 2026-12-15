<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { LocateFixed } from "@lucide/svelte";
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
  import { dayShift } from "@/lib/zone-difference";
  import { timeZoneName } from "@/lib/time-zone-name";
  import { cityRegion, type City } from "@/lib/city";
  import { formatPlace, roundForSharing } from "@/lib/coordinates";
  import { afterPageLoad } from "@/lib/after-page-load";
  import type { CityIndex, CityMatch } from "@/lib/cities";
  import { parseLocalDate } from "@/lib/local-date";
  import { forgetKeptTimeZones } from "@/lib/kept-time-zones";
  import { SHARED_PATH } from "@/lib/routes";
  import { ViewerLocation } from "@/lib/viewer-location.svelte";
  import CitySearch from "@/components/islands/CitySearch.svelte";
  import MonthCalendar from "@/components/islands/MonthCalendar.svelte";
  import ShareButton from "@/components/islands/ShareButton.svelte";
  import ZoneClock, {
    type ClockReading,
    type ClockView,
    type Located,
  } from "@/components/islands/ZoneClock.svelte";
  import { drawLiveSky } from "@/lib/page-sky.svelte";

  const MINUTE_MS = 60 * 1000;

  const pad = (n: number) => String(n).padStart(2, "0");
  const floorToMinute = (d: Date) =>
    new Date(Math.floor(d.getTime() / MINUTE_MS) * MINUTE_MS);

  /* One instant, read on the planner's clock as a wall-clock time in its
     zone and as a Horizon reading under its place's sky. Either side can set
     it, and the side edited last is the source the other is recomputed
     from. A Horizon reading typed in is held as typed rather than read back
     from the instant it resolves to, which would rewrite it under the
     reader's hands: `9:00 pastrise` is a valid reading, but read back from
     its instant it becomes `3:20 tilset`. */
  let source = $state.raw<
    { side: "local" } | { side: "horizon"; reading: ClockReading }
  >({ side: "local" });

  /** Why the reading typed in could not be resolved, if it could not. While
      it stands, the instant is the last one that did, and the clock's other
      side reads none. */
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
    ...(opened ? { shared: opened } : {}),
    onchange: () => {
      /* A city the reader has chosen stands in for wherever they are, so
         their own place moving changes nothing on the clock. */
      if (!chosen) placeChanged();
    },
  });

  /** A city chosen by name to plan in, in place of the reader's own place,
      or null to plan where they are. Held for this visit only: the planner
      opens where its reader is, or where a shared moment was sent from. */
  let chosen = $state.raw<CityMatch | null>(null);

  /** Where the planner's Horizon readings are taken: the chosen city, held
      as every place is (lib/coordinates), else the reader's own place. */
  const place = $derived(
    chosen
      ? {
          latitude: roundForSharing(chosen.latitude),
          longitude: roundForSharing(chosen.longitude),
        }
      : here.place,
  );

  /** The zone the planner's wall-clock times are read and written in — the
      place's, not the browser's, so its clock is the one on the wall under
      the sky its Horizon reading is taken from. */
  const timeZone = $derived(chosen?.zone ?? here.timeZone);
  const toTimeValue = (d: Date) => zonedFields(d, timeZone).time;

  /** After the place the planner reads at has changed. It can bring a new
      zone, and in it the instant on screen may fall on another date: the
      instant is kept and its date re-read there, so the day and the slider
      describe the same moment as before. A reading typed in was typed under
      the old place's sky, so it is resolved again under the new one. */
  function placeChanged() {
    if (instant) date = zonedFields(instant, timeZone).date;
    resolveTyped(bounds);
  }

  /** Plans in a city, or with null, back where the reader is. */
  function choose(city: CityMatch | null) {
    chosen = city;
    placeChanged();
  }

  /** Whether the clock is at the device's own location, leaving the search
      nothing to offer by way of the reader's location. */
  const atDevice = $derived(!chosen && here.source === "device");

  /** The reader's location, offered in the search for a city: the device's,
      asked for unless it is already the place, and back from any chosen
      city to it. Where the device can't say, the clock still goes back from
      a chosen city to whatever place the reader is known by, said in its
      heading, but the search stays open to show the device couldn't. */
  async function useOwnLocation(close: () => void) {
    const before = chosen;
    if (here.source !== "device") await here.locate();
    /* A city chosen while the device was being asked has the last word. */
    if (chosen !== before || !here.place) return;
    if (chosen) choose(null);
    if (here.source === "device") close();
  }

  /* The world's cities, fetched once the page has loaded (lib/cities), to
     name the reader's own place by the city it is in. Until they come, or
     if they don't, the clock is named for its zone. */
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
  /* The planner once kept a list of other cities on the device; it keeps
     none now, so what an earlier visit left there goes. */
  onMount(forgetKeptTimeZones);

  const city = $derived<City | null>(
    chosen ??
      (cities && here.place ? cities.near(cities.index, here.place) : null),
  );

  /** How the clock's place was found, said beside its name; nothing for a
      city chosen by name, nor while the quiet look for the reader's place is
      still out. */
  const located = $derived<Located | null>(
    chosen
      ? null
      : here.source !== "unknown"
        ? here.source
        : here.finding
          ? null
          : "unknown",
  );

  /** What the clock is called: the city it is in, or, at a place no city is
      near, that place's coordinates. The zone names it only while there is
      no place at all; at a place, the city in the zone's name may be nowhere
      near the sky its reading is taken under. */
  const name = $derived(
    city?.name ?? (place ? formatPlace(place) : timeZoneName(timeZone)),
  );

  /** The planner's date, as `YYYY-MM-DD` in its zone: the calendar's, and
      the day the slider spans. */
  let date = $state("");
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

  /** A wall-clock time typed into the clock, on the planner's date. */
  function setTime(time: string) {
    const at = zonedInstant(date, time, timeZone);
    if (!at) return;
    setInstant(at);
  }

  /** A Horizon reading typed into the clock, resolved on the planner's
      date. */
  function setReading(reading: ClockReading) {
    source = { side: "horizon", reading };
    resolveTyped(bounds);
  }

  /** Resolves the reading typed in, if that is the source, within a day.
      With no place to read the sky at, the reading stays as typed and
      nothing moves (the field is shut until there is one). */
  function resolveTyped(within: { start: Date; end: Date } | null) {
    if (source.side !== "horizon") return;
    const { label, hours, minutes } = source.reading;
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
    instant = result.instant;
  }

  /** Sets the moment from the wall clock, as the time field, the slider and
      the minute timer do. */
  function setInstant(at: Date | null) {
    source = { side: "local" };
    problem = null;
    instant = at;
  }

  function setDate(value: string) {
    // Carry the wall-clock time over to the new date, so the clock keeps its
    // time and a typed reading resolves near where it was, within the date
    // picked, so the calendar lands where it was pressed.
    const previous = instant;
    date = value;
    if (previous)
      instant = zonedInstant(value, toTimeValue(previous), timeZone);
    resolveTyped(bounds);
  }

  /** The current minute, advanced by the timer in `onMount`. */
  let currentMinute = $state(floorToMinute(new Date()));

  function setNow(minute = floorToMinute(new Date())) {
    currentMinute = minute;
    date = zonedFields(minute, timeZone).date;
    setInstant(minute);
  }

  /** Whether the instant is stale: a typed reading failed to resolve, so the
      instant is the last one that did, and the wall clock reads none. */
  const stale = $derived(problem !== null && source.side === "horizon");

  /* Whether the converter is showing the current minute. Compared against the
     instant rather than tracked as a flag, so landing on the current minute by
     hand counts too, and a Horizon reading that failed to resolve (leaving
     the clock blank) doesn't. */
  const showingNow = $derived(
    instant !== null &&
      // A Horizon reading can resolve to a moment partway through a minute.
      floorToMinute(instant).getTime() === currentMinute.getTime() &&
      !stale,
  );

  /* Once, as the converter opens: the zone it opens in, not one followed. */
  untrack(() => {
    if (opened) {
      date = zonedFields(opened.at, timeZone).date;
      setInstant(opened.at);
    } else {
      setNow();
    }
  });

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
     and the clock. A Horizon reading that failed to resolve leaves the last
     good instant standing, and the sky with it. While the reader's place is
     still being looked for, and no city stands in for it, the sky the reader
     came from stays up — after the look is started above, since effects run
     in the order they are declared. */
  drawLiveSky(() =>
    instant && place
      ? { at: instant, place }
      : !chosen && here.finding
        ? undefined
        : null,
  );

  /** The moment the converter shows, or null while it shows nothing whole: a
      Horizon reading that failed to resolve leaves the last good instant
      standing, and the share link with it, and a moment with no place is
      only half of one. */
  const shownMoment = $derived(
    instant && place && !stale ? { at: instant, ...place, timeZone } : null,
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
    bounds && place ? daylightWithin(bounds, place) : null,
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

  /** How the moment reads on the clock. A reading typed in shows as typed;
      every other side is read from the instant, and goes blank when it
      can't be, rather than keep a stale reading that no longer matches the
      rest. */
  const view = $derived.by((): ClockView => {
    const typed = source.side === "horizon" ? source.reading : null;
    const at = stale ? null : instant;

    let reading = typed;
    let note = typed ? problem : null;
    if (!typed && at && place) {
      const time = horizonTime(at, place);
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
      reading && at && place
        ? horizonCounterpart(reading.label, at, place)
        : null;

    /* The clock is told by its offset alone, not the zone's name beside it
       (`Eastern Time`): the city and its region above already say where it
       is, and the offset is what the reader compares with another clock, as
       the city search does. Told at the moment on screen, or the last one
       that resolved, since daylight saving moves it. */
    const offsetAt = instant ?? currentMinute;
    return {
      name,
      located,
      detail: [city && cityRegion(city), gmtOffsetName(offsetAt, timeZone)]
        .filter(Boolean)
        .join(" · "),
      time: at ? zonedFields(at, timeZone).time : "",
      timeText: at
        ? at.toLocaleTimeString(undefined, {
            hour: "numeric",
            minute: "2-digit",
            timeZone,
          })
        : "—",
      /* The planner's date rather than the instant's, which is always the
         same day but goes blank with a reading that didn't resolve, while
         the date can still be changed. Parsed as a local midnight, so read
         back in the browser's zone. */
      date: (parseLocalDate(date) ?? new Date()).toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
      }),
      reading,
      readingText: reading
        ? `${reading.hours}:${pad(reading.minutes)} ${reading.label}`
        : "—",
      counterpart: counterpart ? readingText(counterpart) : null,
      readingDisabled: !place,
      note,
    };
  });

  /** The clock's Horizon reading with its other half, as said aloud. */
  const spoken = $derived(
    view.readingText + (view.counterpart ? ` (${view.counterpart})` : ""),
  );

  /* What an edit converted to, for a screen reader: the fields themselves
     announce only when focused, so the side not being edited says its new
     reading here. */
  const announcement = $derived(
    source.side === "local"
      ? `Horizon Time ${spoken}`
      : `Local Time ${view.timeText}` +
          (view.counterpart ? `. Also ${view.counterpart}` : ""),
  );

  /** The moment as it falls in a city the search finds, said briefly beside
      it: its time there, its day against the planner's, and its zone's
      offset from GMT. With no moment on screen, the offset is today's. */
  const readingIn = ({ zone }: CityMatch) => {
    const at = stale ? null : instant;
    const offset = gmtOffsetName(at ?? new Date(), zone);
    if (!at) return offset;
    const time = at.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
      timeZone: zone,
    });
    const shift = dayShift(zonedFields(at, zone).date, date);
    return [time, shift, offset].filter(Boolean).join(" · ");
  };

  /** Whether a city the search finds is the one already chosen. */
  const isChosen = (match: CityMatch) =>
    chosen !== null &&
    match.latitude === chosen.latitude &&
    match.longitude === chosen.longitude &&
    match.name === chosen.name;
</script>

<div class="mx-auto flex w-full max-w-2xl flex-col gap-4">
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
        aria-valuetext="{view.timeText}, {spoken}"
        oninput={(e) => {
          if (!bounds) return;
          setInstant(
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

  <!-- The slider follows the clock, and either of its sides sets the
       moment. Its name opens the search for a city to plan in, which offers
       the reader's own location too, and its date the calendar, which sets
       the day. -->
  <ZoneClock {view} ontime={setTime} onreading={setReading}>
    {#snippet calendar(close: () => void)}
      <MonthCalendar
        value={date}
        today={zonedFields(currentMinute, timeZone).date}
        onselect={setDate}
        onpick={close}
      />
    {/snippet}
    {#snippet actions()}
      <ShareButton
        url={shareUrl}
        title="A moment in Horizon Time"
        name="Share for {view.name}"
        iconOnly
      />
    {/snippet}
    {#snippet citySearch(close: () => void)}
      <CitySearch
        current={isChosen}
        reading={readingIn}
        onchoose={(city) => {
          choose(city);
          close();
        }}
        onclose={close}
      >
        {#snippet own()}
          <!-- Drawn as one of the matches, ahead of any. -->
          <button
            type="button"
            class="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm transition-colors hover:bg-white/35 focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:outline-none disabled:cursor-default disabled:hover:bg-transparent dark:hover:bg-white/5 dark:focus-visible:ring-gray-500"
            disabled={atDevice || here.locating}
            onclick={() => useOwnLocation(close)}
          >
            <LocateFixed
              size={14}
              class="shrink-0 text-muted"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1 font-semibold text-ink"
              >Use Precise Location</span
            >
            <span class="shrink-0 text-xs text-faint">
              {here.locating
                ? "Locating…"
                : atDevice
                  ? "Current"
                  : here.locateFailed
                    ? "Unavailable"
                    : ""}
            </span>
          </button>
        {/snippet}
      </CitySearch>
      <!-- GeoNames' licence (CC BY 4.0) asks for its credit. -->
      <p class="text-xs text-faint">
        Cities from <a
          href="https://www.geonames.org/"
          class="font-medium text-faint underline"
          target="_blank"
          rel="noreferrer">GeoNames</a
        >, under
        <a
          href="https://creativecommons.org/licenses/by/4.0/"
          class="font-medium text-faint underline"
          target="_blank"
          rel="noreferrer">CC BY 4.0</a
        >.
      </p>
    {/snippet}
  </ZoneClock>

  <p class="sr-only" aria-live="polite">{announcement}</p>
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
