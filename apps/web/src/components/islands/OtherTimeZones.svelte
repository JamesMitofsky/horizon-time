<script lang="ts">
  import { onMount } from "svelte";
  import { X } from "@lucide/svelte";
  import type { HorizonCoordinates } from "@horizon-time/core";
  import { horizonPair, pairText, readingText } from "@/lib/horizon-pair";
  import { roundForSharing } from "@/lib/coordinates";
  import {
    daylightDifferenceText,
    daylightOn,
    daylightText,
  } from "@/lib/daylight";
  import {
    keepTimeZones,
    keptTimeZones,
    type KeptZone,
  } from "@/lib/kept-time-zones";
  import {
    buildTimeZoneMap,
    cellPlace,
    zoneMark,
    type TimeZoneMap,
  } from "@/lib/time-zone-map";
  import { timeZoneName } from "@/lib/time-zone-name";
  import { utcOffsetName, zonedFields } from "@/lib/zoned-time";
  import type { HorizonMoment } from "@/lib/horizon-moment";
  import type { Place } from "@/lib/viewer-location.svelte";
  import ShareButton from "@/components/islands/ShareButton.svelte";
  import TimeZonePicker from "@/components/islands/TimeZonePicker.svelte";

  /* The planner's moment as it is somewhere else — where the people it is
     shared with are — each with a link of its own. A zone is chosen at a
     place on the map, and the moment is read there twice over: on the
     zone's clock, with its offset from UTC, and under the place's own sky,
     as its Horizon reading. Its link names both, so its page, preview image
     and calendar event show whoever it is sent to the moment as it falls
     for them: a link sent to Tokyo previews in Tokyo's time, on Tokyo's
     day, and by Tokyo's sunrise and sunset. */

  let {
    at,
    date,
    place,
    homeZone,
    shareUrl,
  }: {
    /** The moment on screen, or null while the planner shows none. */
    at: Date | null;
    /** The planner's date, as `YYYY-MM-DD` in the place's zone, which a
        zone's own date is told against. */
    date: string;
    /** Where the moment is planned, which the map marks. */
    place: Place | null;
    /** The zone the planner itself reads the moment in. */
    homeZone: string;
    /** The link to the moment at another place and on another clock, or
        null while there is nothing whole to share. */
    shareUrl: (other: Omit<HorizonMoment, "at">) => string | null;
  } = $props();

  const DAY_MS = 86_400_000;

  let zones = $state<KeptZone[]>(keptTimeZones());

  let map = $state.raw<TimeZoneMap | null>(null);
  /** The coastlines, which the map clips its zones to. */
  let land = $state("");

  /* The lookup's map of every zone's shape is the better part of the script
     a live page loads, so it is fetched as `ViewerLocation` fetches it, on
     its own (the two share the one download), and the land with it. The
     map is built once both are here; until then its frame holds its place.
     A zone kept by name alone is placed then, at the middle of its land,
     and kept with that place from then on. */
  onMount(() => {
    let cancelled = false;
    void Promise.all([
      import("@photostructure/tz-lookup"),
      import("@/lib/world-land"),
    ]).then(([{ default: lookup }, { landCells, landPath }]) => {
      if (cancelled) return;
      const path = landPath();
      const built = buildTimeZoneMap(lookup, landCells(path));
      map = built;
      land = path;
      if (zones.some((kept) => !kept.place)) {
        zones = zones.map((kept) => {
          if (kept.place) return kept;
          const mark = zoneMark(built, kept.zone);
          return mark ? { ...kept, place: rounded(cellPlace(mark)) } : kept;
        });
        keepTimeZones(zones);
      }
    });
    return () => (cancelled = true);
  });

  const rounded = ({ latitude, longitude }: HorizonCoordinates) => ({
    latitude: roundForSharing(latitude),
    longitude: roundForSharing(longitude),
  });

  function add(zone: string, at: HorizonCoordinates) {
    if (zones.some((kept) => kept.zone === zone)) return;
    zones = [...zones, { zone, place: rounded(at) }];
    keepTimeZones(zones);
  }

  function remove(zone: string) {
    zones = zones.filter((kept) => kept.zone !== zone);
    keepTimeZones(zones);
  }

  /** How many days a zone's date is from the planner's, as a reader would
      say it beside the time: `+1 day`, `−1 day`, or nothing on the same
      date. Both are calendar dates, so read as UTC they differ by whole
      days. */
  function dayShift(zoneDate: string): string | null {
    const days = Math.round((Date.parse(zoneDate) - Date.parse(date)) / DAY_MS);
    if (!days) return null;
    return `${days > 0 ? "+" : "−"}${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"}`;
  }

  /** The planner's own daylight, sunrise to sunset on its date, which each
      zone's is told against. */
  const homeDaylight = $derived(place ? daylightOn(date, place) : null);

  /** How much more or less daylight a place has than the planner's, on the
      date the moment falls on there, with both lengths for a title. Null
      where either is unknown: no place yet, or a day the sun doesn't both
      rise and set. */
  function daylightAgainstHome(zoneDate: string, where: HorizonCoordinates) {
    const there = daylightOn(zoneDate, where);
    if (there === null || homeDaylight === null) return null;
    return {
      text: daylightDifferenceText(there, homeDaylight),
      title: `${daylightText(there)} of daylight here, ${daylightText(homeDaylight)} where the moment is planned`,
    };
  }

  /** The moment as it falls in a zone, at a place in it: its wall-clock
      time and day against the planner's, the zone's offset from UTC then,
      the Horizon reading under that place's sky, with its flipside, and
      its daylight against the planner's. With no moment on screen the
      offset is today's, as the zone's clock reads now, and the daylight is
      on the planner's date. */
  const readingIn = (zone: string, where: HorizonCoordinates | null) => {
    const pair = at && where ? horizonPair(at, where) : null;
    const zoneDate = at ? zonedFields(at, zone).date : date;
    return {
      time: at
        ? at.toLocaleTimeString(undefined, {
            hour: "numeric",
            minute: "2-digit",
            timeZone: zone,
          })
        : "—",
      shift: at ? dayShift(zoneDate) : null,
      offset: utcOffsetName(at ?? new Date(), zone),
      /* Null only above the polar circles, where the sun has no pair of
         crossings to measure from; the converter shows the same dash. */
      horizon: pair ? readingText(pair.reading) : "—",
      flipside: pair ? readingText(pair.flipside) : null,
      /* Both as one, for the picker's line of `·`-separated parts. */
      horizonPair: pair ? pairText(pair) : "—",
      daylight: where ? daylightAgainstHome(zoneDate, where) : null,
    };
  };

  const rows = $derived(
    zones.map(({ zone, place: where }) => ({
      zone,
      name: timeZoneName(zone),
      url: where ? shareUrl({ ...where, timeZone: zone }) : null,
      ...readingIn(zone, where),
    })),
  );

  const caption = "text-xs font-semibold tracking-wide text-muted uppercase";
</script>

<section class="flex flex-col gap-3" aria-labelledby="ht-other-zones">
  <h2 id="ht-other-zones" class={caption}>Other Time Zones</h2>

  {#if rows.length}
    <ul class="flex flex-col gap-2">
      {#each rows as row (row.zone)}
        <li
          class="flex items-center gap-3 rounded-lg border border-gray-200 bg-white px-4 py-2 dark:border-gray-800 dark:bg-gray-900"
        >
          <div class="flex min-w-0 flex-1 flex-col">
            <p class="flex flex-wrap items-baseline gap-x-2">
              <span
                class="font-bold text-gray-900 tabular-nums dark:text-gray-100"
                >{row.time}</span
              >
              {#if row.shift}
                <span class="text-xs text-muted">{row.shift}</span>
              {/if}
              <span class="text-sm text-muted tabular-nums">{row.horizon}</span>
              {#if row.flipside}
                <span class="text-xs text-faint tabular-nums"
                  >{row.flipside}</span
                >
              {/if}
            </p>
            <p class="truncate text-xs text-faint">
              <span title={row.zone}>{row.name} · {row.offset}</span
              >{#if row.daylight}{" · "}<span title={row.daylight.title}
                  >{row.daylight.text}</span
                >{/if}
            </p>
          </div>
          <ShareButton
            url={row.url}
            title="A moment in Horizon Time"
            name="Share for {row.name}"
          />
          <button
            type="button"
            class="button-icon"
            onclick={() => remove(row.zone)}
            title="Remove {row.name}"
          >
            <X size={16} aria-hidden="true" />
            <span class="sr-only">Remove {row.name}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  <TimeZonePicker
    {map}
    {land}
    added={zones}
    {place}
    {homeZone}
    reading={(zone, where) => {
      const { time, shift, offset, horizonPair, daylight } = readingIn(
        zone,
        where,
      );
      return [
        shift ? `${time} ${shift}` : time,
        offset,
        horizonPair,
        ...(daylight ? [daylight.text] : []),
      ];
    }}
    onadd={add}
  />
</section>
