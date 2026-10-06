<script lang="ts">
  import { onMount } from "svelte";
  import { ArrowUpRight, LocateFixed, RotateCcw } from "@lucide/svelte";
  import {
    daylightWithin,
    horizonTime,
    instantFromHorizonTimeWithin,
    type HorizonLabel,
  } from "@/lib/horizon-time";
  import {
    CONVERTER_PATH,
    MOMENT_PATH,
    horizonMomentSearch,
    momentTitle,
    roundForSharing,
  } from "@/lib/horizon-moment";
  import MonthCalendar from "@/components/islands/MonthCalendar.svelte";

  let {
    latitude: initialLatitude,
    longitude: initialLongitude,
    place: initialPlace,
    shared,
  }: {
    latitude: number;
    longitude: number;
    place: string;
    /** The moment a shared link names, to open on instead of now. */
    shared?: { at: Date; latitude: number; longitude: number };
  } = $props();

  const LABELS: HorizonLabel[] = ["pastrise", "tilset", "pastset", "tilrise"];
  const HORIZON_TIME_HREF = "https://paragonday.systems/";
  const MINUTE_MS = 60 * 1000;

  const pad = (n: number) => String(n).padStart(2, "0");
  const toDateValue = (d: Date) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const toTimeValue = (d: Date) =>
    `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const floorToMinute = (d: Date) =>
    new Date(Math.floor(d.getTime() / MINUTE_MS) * MINUTE_MS);

  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  /* One date, shared by both sides: a Horizon reading is resolved to the
     instant it names on that local date, so the two sides always describe the
     same day. Within the day, each side keeps its own fields, and whichever was
     edited last is the source the other is recomputed from. Deriving both from
     one shared instant instead would rewrite the side being typed into:
     `9:00 pastrise` is a valid reading, but read back from its instant it
     becomes `3:20 tilset`. */
  let source = $state<"local" | "horizon">("local");

  /* A shared link brings its place with it: its Horizon reading is only the
     sender's if it is read under the sender's sky. */
  let latitude = $state(shared?.latitude ?? initialLatitude);
  let longitude = $state(shared?.longitude ?? initialLongitude);
  let locating = $state(false);
  let locateFailed = $state(false);
  /* Where the coordinates came from. Only the home default may be replaced by
     the IP guess: once the reader has used the device's location, a slow guess
     arriving afterwards must not overwrite it, and a shared link's place is
     part of what the link says. */
  let locationSource = $state<"default" | "approximate" | "device" | "shared">(
    shared ? "shared" : "default",
  );
  let approximateCity = $state<string | null>(null);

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

  /* No range check: the coordinates only ever come from the site's own
     constants, the device's geolocation, or the location route and a shared
     link's moment, both of which validate what they hand over. */
  const coordinates = () => ({ latitude, longitude });

  /* A shared place is named by its coordinates rather than by a name the link
     carries: a link is anyone's to write, and a name in it would put their
     words on this page. Home keeps its name, since that one is the site's. */
  const formatCoordinates = (lat: number, lon: number) =>
    `${Math.abs(lat)}°${lat < 0 ? "S" : "N"}, ${Math.abs(lon)}°${lon < 0 ? "W" : "E"}`;

  /** Names the place the readings are for, now there are no coordinate fields
      to show it. */
  const placeLabel = $derived(
    locationSource === "device"
      ? "Your location"
      : locationSource === "approximate"
        ? `~${approximateCity ?? "your area"}`
        : locationSource === "shared" &&
            (latitude !== initialLatitude || longitude !== initialLongitude)
          ? formatCoordinates(latitude, longitude)
          : initialPlace,
  );

  /** Local midnight at the start of the shared date, and at the start of the
      next one — 23 or 25 hours apart across a DST change, not always 24. */
  const bounds = $derived.by((): { start: Date; end: Date } | null => {
    const match = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(date);
    if (!match) return null;
    const [year, month, day] = [+match[1], +match[2] - 1, +match[3]];
    return {
      start: new Date(year, month, day),
      end: new Date(year, month, day + 1),
    };
  });

  /** A wall-clock time on the shared date, as the browser resolves it. */
  const atWallClock = (h: number, m: number): Date | null => {
    if (!bounds) return null;
    const { start } = bounds;
    return new Date(
      start.getFullYear(),
      start.getMonth(),
      start.getDate(),
      h,
      m,
    );
  };

  function syncFromLocal() {
    source = "local";
    if (!instant) {
      problem = null;
      return;
    }
    const time = horizonTime(instant, coordinates());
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
      coordinates(),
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
      instant = atWallClock(previous.getHours(), previous.getMinutes());
    resync();
  }

  /** The current minute, advanced by the timer in `onMount`. */
  let clock = $state(floorToMinute(new Date()));

  function setNow(minute = floorToMinute(new Date())) {
    clock = minute;
    date = toDateValue(minute);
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

  function locate() {
    if (!("geolocation" in navigator)) {
      locateFailed = true;
      return;
    }
    locating = true;
    locateFailed = false;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        latitude = roundForSharing(position.coords.latitude);
        longitude = roundForSharing(position.coords.longitude);
        locationSource = "device";
        locating = false;
        resync();
      },
      () => {
        locating = false;
        locateFailed = true;
      },
      { maximumAge: 10 * 60 * 1000, timeout: 15000 },
    );
  }

  if (shared) {
    date = toDateValue(shared.at);
    instant = shared.at;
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

  /* Opens on the reader's own sky rather than the site's home where the IP can
     be placed. Fetched rather than asked for with the geolocation API, because
     that prompts for permission before the reader has done anything. Any
     failure (local dev, an unplaceable address, a network error) leaves the
     home default in place. A shared link already says whose sky to use. */
  onMount(() => {
    if (locationSource !== "default") return;
    const controller = new AbortController();
    fetch("/api/approximate-location", { signal: controller.signal })
      .then((response) => (response.status === 200 ? response.json() : null))
      .then(
        (
          guess: {
            latitude: number;
            longitude: number;
            city: string | null;
          } | null,
        ) => {
          if (!guess || locationSource !== "default") return;
          latitude = roundForSharing(guess.latitude);
          longitude = roundForSharing(guess.longitude);
          approximateCity = guess.city;
          locationSource = "approximate";
          resync();
        },
      )
      .catch(() => {});
    return () => controller.abort();
  });

  /** The moment the converter shows, or null while it shows nothing whole: a
      Horizon reading that failed to resolve leaves the last good instant
      standing, and the address bar with it. */
  const shownMoment = $derived(
    instant && !(problem && source === "horizon")
      ? { at: instant, latitude, longitude, timeZone }
      : null,
  );

  /* The address bar always names the moment on screen, so whatever is shared
     from it — a copied link, the browser's share sheet — opens on that moment
     and previews it. The tab's title follows, as the moment page's own title
     does, so the two never disagree. Replaced rather than pushed, so dragging
     the slider isn't a hundred steps of Back. Debounced by the effect's own
     cleanup, because Safari throws once a page replaces its URL ~100 times in
     ten seconds, which one drag can reach. The path check is for a navigation
     already underway, whose new page this must not rename. */
  $effect(() => {
    if (!shownMoment) return;
    const url = `${MOMENT_PATH}?${horizonMomentSearch(shownMoment)}`;
    const title = momentTitle(shownMoment);
    const timer = setTimeout(() => {
      const path = location.pathname.replace(/\/$/, "");
      if (path !== CONVERTER_PATH && path !== MOMENT_PATH) return;
      // ClientRouter keeps its own entry in `history.state`; passing it back
      // keeps Back and Forward working.
      history.replaceState(history.state, "", url);
      document.title = title;
    }, 300);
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
    bounds ? daylightWithin(bounds, coordinates()) : null,
  );

  const ticks = $derived(
    bounds
      ? [0, 6, 12, 18].map((h) => {
          const at = atWallClock(h, 0)!;
          return {
            at: along(at),
            text: at.toLocaleTimeString(undefined, { hour: "numeric" }),
          };
        })
      : [],
  );

  const readout = $derived(
    problem && source === "local" ? "—" : `${hours}:${pad(minutes)} ${label}`,
  );
  const localReadout = $derived(
    instant && !(problem && source === "horizon")
      ? instant.toLocaleTimeString(undefined, {
          hour: "numeric",
          minute: "2-digit",
        })
      : "—",
  );

  const field =
    "w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 tabular-nums focus:ring-2 focus:ring-gray-400 focus:outline-none dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:focus:ring-gray-500";
  const caption =
    "text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400";
  const card = (active: boolean) =>
    `flex flex-col gap-3 rounded-lg border px-4 py-4 transition-colors ${
      active
        ? "border-gray-400 bg-white dark:border-gray-500 dark:bg-gray-900"
        : "border-gray-200 bg-gray-50 dark:border-gray-800 dark:bg-gray-900/50"
    }`;
</script>

<div class="mx-auto flex max-w-2xl flex-col gap-4">
  <div
    class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"
  >
    <div class="min-w-0 sm:w-xs">
      <MonthCalendar value={date} onselect={setDate} />
    </div>
    <!-- Hidden rather than removed while showing now, so its space stays held
         and the page doesn't jump when it appears. `invisible` also takes it
         out of the tab order and the accessibility tree. -->
    <button
      type="button"
      onclick={() => setNow()}
      class="inline-flex h-9 items-center gap-1.5 self-end rounded-md border border-gray-200 bg-white px-3 text-sm text-gray-700 transition-[color,background-color,opacity,visibility] hover:bg-gray-50 sm:self-start dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800 {showingNow
        ? 'invisible opacity-0'
        : 'opacity-100'}"
    >
      <RotateCcw size={14} aria-hidden="true" />
      Now
    </button>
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
        {#each daylight ?? [] as span}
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
      {#each ticks as tick, i}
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
        <h2 id="ht-local" class={caption}>Sexagesimal Time</h2>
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
        <span class="sr-only">Sexagesimal time</span>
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
            value={hours}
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
            value={pad(minutes)}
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
            value={label}
            onchange={(e) => {
              label = e.currentTarget.value as HorizonLabel;
              syncFromHorizon();
            }}
          >
            {#each LABELS as option}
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

  <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
    <span
      class="text-sm text-gray-500 dark:text-gray-400"
      title={locationSource === "approximate"
        ? "Approximated from your IP address"
        : undefined}>{placeLabel}</span
    >
    <button
      type="button"
      onclick={locate}
      disabled={locating}
      class="inline-flex items-center gap-1 rounded-md border border-gray-200 px-2 py-0.5 text-xs text-gray-400 transition-colors hover:border-gray-300 hover:bg-gray-50 hover:text-gray-700 focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:outline-none disabled:opacity-50 dark:border-gray-800 dark:text-gray-500 dark:hover:border-gray-700 dark:hover:bg-gray-900 dark:hover:text-gray-300 dark:focus-visible:ring-gray-500"
    >
      <LocateFixed size={12} aria-hidden="true" />
      {locating
        ? "Locating…"
        : locateFailed
          ? "Unavailable"
          : "Use precise location"}
    </button>
  </div>

  <p class="text-sm text-gray-500 dark:text-gray-400">
    An artifact in dialogue with <a
      href={HORIZON_TIME_HREF}
      target="_blank"
      rel="noreferrer noopener"
      class="paragonday-name whitespace-nowrap text-gray-700 italic underline decoration-gray-300 underline-offset-2 transition-colors hover:text-gray-900 hover:decoration-gray-500 dark:text-gray-300 dark:decoration-gray-600 dark:hover:text-gray-100 dark:hover:decoration-gray-400"
      >Paragonday Systems<ArrowUpRight
        size={13}
        class="mb-0.5 ml-0.5 inline opacity-50"
        aria-hidden="true"
      /></a
    >
  </p>
</div>

<style>
  /* GLC Plantin, for Paragonday Systems' name alone. A commercial face, so the
     file is cut down to exactly what that name needs: its 13 characters, the
     "st" ligature in "Systems", and kerning (8 KB rather than 439 KB). Other
     text set in it falls back to the surrounding face. If the name's text ever
     changes, regenerate it from the original OTF:
       pyftsubset glc-plantin.otf --text="Paragonday Systems" \
         --glyphs=uniFB06 --no-layout-closure --layout-features=kern,liga \
         --no-hinting --desubroutinize --name-IDs=0,1,2 \
         --drop-tables+=FFTM --flavor=woff2
     `--no-layout-closure` keeps the font's other ligatures (æ, œ), which this
     name never triggers, out of the file; `uniFB06` is the one it does use.
     The face is italic, and declared so: the link is italic too, and a face
     declared normal would get a synthetic slant on top of its real one. */
  @font-face {
    font-family: "GLC Plantin Paragonday";
    src: url("../../assets/fonts/glc-plantin-italic-paragonday.woff2")
      format("woff2");
    font-style: italic;
    font-weight: 400;
    font-display: swap;
  }

  .paragonday-name {
    /* Falls back to the face it would otherwise inherit, so a failed load
       — or a letter outside the subset — reads as the line around it. */
    font-family: "GLC Plantin Paragonday", var(--font-mulish);
  }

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
