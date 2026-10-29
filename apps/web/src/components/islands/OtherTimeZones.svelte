<script lang="ts">
  import { onMount } from "svelte";
  import { X } from "@lucide/svelte";
  import type { HorizonCoordinates } from "@horizon-time/core";
  import { horizonPair, pairText } from "@/lib/horizon-pair";
  import { formatCoordinates, roundForSharing } from "@/lib/coordinates";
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
  import { utcOffsetName, zonedFields } from "@/lib/zoned-time";
  import { dayShift } from "@/lib/zone-difference";
  import type { HorizonMoment } from "@/lib/horizon-moment";
  import type { Place } from "@/lib/viewer-location.svelte";
  import ShareButton from "@/components/islands/ShareButton.svelte";
  import TimeZonePicker from "@/components/islands/TimeZonePicker.svelte";
  import ZoneClock, {
    type Clock,
    type ClockReading,
    type ClockView,
  } from "@/components/islands/ZoneClock.svelte";

  /* The planner's moment as it is somewhere else — where the people it is
     shared with are — each a clock of its own, as able to set the moment as
     the planner's own clock is, and each with a link of its own. A zone is
     chosen at a place on the map, and the moment is read there twice over:
     on the zone's clock, with its offset from UTC, and under the place's own
     sky, as its Horizon reading. Its link names both, so its page, preview
     image and calendar event show whoever it is sent to the moment as it
     falls for them: a link sent to Tokyo previews in Tokyo's time, on
     Tokyo's day, and by Tokyo's sunrise and sunset. */

  let {
    at,
    date,
    place,
    homeZone,
    shareUrl,
    view,
    ontime,
    onreading,
    onremove,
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
    /** How the moment reads on a zone's clock. */
    view: (clock: Clock) => ClockView;
    /** A wall-clock time typed into a zone's clock, as `HH:MM`. */
    ontime: (clock: Clock, time: string) => void;
    /** A Horizon reading typed into a zone's clock. */
    onreading: (clock: Clock, reading: ClockReading) => void;
    /** A zone taken off the planner. */
    onremove: (zone: string) => void;
  } = $props();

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
    onremove(zone);
  }

  /** The moment as it would fall in a zone chosen on the map, at a place in
      it, for the picker's line before the zone is added: its wall-clock time
      and day against the planner's, the zone's offset from UTC then, and the
      Horizon reading under that place's sky, with its flipside. With no
      moment on screen the offset is today's, as the zone's clock reads
      now. */
  const readingIn = (zone: string, where: HorizonCoordinates) => {
    const pair = at ? horizonPair(at, where) : null;
    const time = at
      ? at.toLocaleTimeString(undefined, {
          hour: "numeric",
          minute: "2-digit",
          timeZone: zone,
        })
      : "—";
    const shift = at ? dayShift(zonedFields(at, zone).date, date) : null;
    return [
      shift ? `${time} ${shift}` : time,
      utcOffsetName(at ?? new Date(), zone),
      /* Null only above the polar circles, where the sun has no pair of
         crossings to measure from; the clocks show the same dash. */
      pair ? pairText(pair) : "—",
    ];
  };

  const clocks = $derived(
    zones.map(({ zone, place: where }): Clock => ({
      id: zone,
      zone,
      place: where,
    })),
  );

  const caption = "text-xs font-semibold tracking-wide text-muted uppercase";
</script>

{#each clocks as clock (clock.zone)}
  {@const shown = view(clock)}
  <ZoneClock
    view={shown}
    ontime={(time) => ontime(clock, time)}
    onreading={(reading) => onreading(clock, reading)}
  >
    {#snippet actions()}
      <ShareButton
        url={clock.place
          ? shareUrl({ ...clock.place, timeZone: clock.zone })
          : null}
        title="A moment in Horizon Time"
        name="Share for {shown.name}"
      />
      <button
        type="button"
        class="button-icon"
        onclick={() => remove(clock.zone)}
        title="Remove {shown.name}"
      >
        <X size={16} aria-hidden="true" />
        <span class="sr-only">Remove {shown.name}</span>
      </button>
    {/snippet}
    {#snippet footer()}
      {#if clock.place}
        <!-- Where this clock's Horizon reading is taken: the place it was
             chosen at on the map, which needn't be the zone's city. -->
        <span class="text-xs text-faint"
          >{formatCoordinates(
            clock.place.latitude,
            clock.place.longitude,
          )}</span
        >
      {/if}
    {/snippet}
  </ZoneClock>
{/each}

<section class="mt-4 flex flex-col gap-3" aria-labelledby="ht-add-zone">
  <h2 id="ht-add-zone" class={caption}>Add a Time Zone</h2>

  <TimeZonePicker
    {map}
    {land}
    added={zones}
    {place}
    {homeZone}
    reading={readingIn}
    onadd={add}
  />
</section>
