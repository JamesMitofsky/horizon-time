<script lang="ts">
  import { onMount } from "svelte";
  import { X } from "@lucide/svelte";
  import { roundForSharing } from "@/lib/coordinates";
  import {
    keepTimeZones,
    keptTimeZones,
    keptZoneKey,
    type KeptZone,
  } from "@/lib/kept-time-zones";
  import { afterPageLoad } from "@/lib/after-page-load";
  import type { CityMatch } from "@/lib/cities";
  import { gmtOffsetName, zonedFields } from "@/lib/zoned-time";
  import { dayShift } from "@/lib/zone-difference";
  import CitySearch from "@/components/islands/CitySearch.svelte";
  import ZoneClock, {
    type Clock,
    type ClockReading,
    type ClockView,
  } from "@/components/islands/ZoneClock.svelte";

  /* The planner's moment as it is somewhere else — in the cities of the
     people it is planned with — each a clock of its own, as able to set the
     moment as the planner's own clock is. A city is found by name, and the
     moment is read there twice over: on its zone's clock, with its offset
     from GMT, and under its own sky, as its Horizon reading. The moment is
     shared from the planner's own clock alone, so there is one link to it
     rather than one per city. */

  let {
    at,
    date,
    view,
    ontime,
    onreading,
    onremove,
  }: {
    /** The moment on screen, or null while the planner shows none. */
    at: Date | null;
    /** The planner's date, as `YYYY-MM-DD` in its own zone, which a city's
        own date is told against. */
    date: string;
    /** How the moment reads on a city's clock. */
    view: (clock: Clock) => ClockView;
    /** A wall-clock time typed into a city's clock, as `HH:MM`. */
    ontime: (clock: Clock, time: string) => void;
    /** A Horizon reading typed into a city's clock. */
    onreading: (clock: Clock, reading: ClockReading) => void;
    /** A clock taken off the planner, by its id. */
    onremove: (id: string) => void;
  } = $props();

  let zones = $state<KeptZone[]>(keptTimeZones());

  /* The cities are fetched once the page has loaded, for the search to have
     them ready, and so that anything kept before cities were is brought up
     to date: a zone kept by name alone is placed at the city it was named
     for, and a place chosen on the map the planner once had is named for the
     city it is in.
     Each is kept so from then on. */
  onMount(() => {
    let cancelled = false;
    afterPageLoad(() => {
      void import("@/lib/cities")
        .then(async (cities) => ({ cities, index: await cities.loadCities() }))
        .then(({ cities, index }) => {
          if (cancelled || zones.every((kept) => kept.place && kept.city))
            return;
          zones = zones.map((kept) => {
            if (!kept.place) {
              const city = cities.cityOfZone(index, kept.zone);
              return city ? keptAs(city) : kept;
            }
            if (!kept.city) {
              const city = cities.cityNear(index, kept.place);
              return city ? { ...kept, city: nameOf(city) } : kept;
            }
            return kept;
          });
          keepTimeZones(zones);
        })
        .catch(() => {
          /* The search shows the failure, and tries again, when it's used. */
        });
    });
    return () => (cancelled = true);
  });

  const nameOf = ({
    name,
    country,
    region,
  }: Pick<CityMatch, "name" | "country" | "region">) => ({
    name,
    country,
    region,
  });

  /** A city as the planner keeps it: at its place held as every place is
      (lib/coordinates), which is also what tells it from any other. */
  const keptAs = (city: CityMatch): KeptZone => ({
    zone: city.zone,
    place: {
      latitude: roundForSharing(city.latitude),
      longitude: roundForSharing(city.longitude),
    },
    city: nameOf(city),
  });

  const isKept = (city: CityMatch) => {
    const key = keptZoneKey(keptAs(city));
    return zones.some((kept) => keptZoneKey(kept) === key);
  };

  function add(city: CityMatch) {
    if (isKept(city)) return;
    zones = [...zones, keptAs(city)];
    keepTimeZones(zones);
  }

  function remove(id: string) {
    zones = zones.filter((kept) => keptZoneKey(kept) !== id);
    keepTimeZones(zones);
    onremove(id);
  }

  /** The moment as it falls in a city found by the search, said briefly
      beside it: its time there, its day against the planner's, and its
      zone's offset from GMT. With no moment on screen, the offset is
      today's. */
  const readingIn = ({ zone }: CityMatch) => {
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

  const clocks = $derived(
    zones.map((kept): Clock => ({
      id: keptZoneKey(kept),
      zone: kept.zone,
      place: kept.place,
      city: kept.city,
    })),
  );

  const caption = "text-xs font-semibold tracking-wide text-muted uppercase";
</script>

{#each clocks as clock (clock.id)}
  {@const shown = view(clock)}
  <ZoneClock
    view={shown}
    ontime={(time) => ontime(clock, time)}
    onreading={(reading) => onreading(clock, reading)}
  >
    {#snippet actions()}
      <button
        type="button"
        class="button-icon"
        onclick={() => remove(clock.id!)}
        title="Remove {shown.name}"
      >
        <X size={16} aria-hidden="true" />
        <span class="sr-only">Remove {shown.name}</span>
      </button>
    {/snippet}
  </ZoneClock>
{/each}

<section class="mt-4 flex flex-col gap-3" aria-labelledby="ht-add-city">
  <h2 id="ht-add-city" class={caption}>Add a City</h2>

  <div
    class="flex flex-col gap-1 rounded-lg border border-gray-200 bg-white px-4 py-4 dark:border-gray-800 dark:bg-gray-900"
  >
    <CitySearch added={isKept} reading={readingIn} onadd={add} />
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
  </div>
</section>
