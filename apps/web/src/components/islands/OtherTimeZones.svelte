<script lang="ts">
  import { X } from "@lucide/svelte";
  import { keepTimeZones, keptTimeZones } from "@/lib/kept-time-zones";
  import { timeZoneName } from "@/lib/time-zone-name";
  import { zonedFields } from "@/lib/zoned-time";
  import type { Place } from "@/lib/viewer-location.svelte";
  import ShareButton from "@/components/islands/ShareButton.svelte";
  import TimeZonePicker from "@/components/islands/TimeZonePicker.svelte";

  /* The planner's moment read on other clocks than the place's — the ones the
     people it is shared with keep — each with a link of its own. A link
     names the zone its wall-clock time is read in, and its page, preview
     image and calendar event all read the time there, so a link sent to
     someone in Tokyo previews in Tokyo's time and on Tokyo's day. The
     Horizon reading is the same in every link: it is the place's sky the
     moment is planned under, wherever the clock it is read beside. */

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
    /** The link to the moment read in a zone, or null while there is
        nothing whole to share. */
    shareUrl: (timeZone: string) => string | null;
  } = $props();

  const DAY_MS = 86_400_000;

  let zones = $state(keptTimeZones());

  function add(zone: string) {
    if (zones.includes(zone)) return;
    zones = [...zones, zone];
    keepTimeZones(zones);
  }

  function remove(zone: string) {
    zones = zones.filter((z) => z !== zone);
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

  /** The moment's time in a zone, and its day against the planner's. */
  const readingIn = (zone: string) => ({
    time: at
      ? at.toLocaleTimeString(undefined, {
          hour: "numeric",
          minute: "2-digit",
          timeZone: zone,
        })
      : "—",
    shift: at ? dayShift(zonedFields(at, zone).date) : null,
  });

  const rows = $derived(
    zones.map((zone) => ({
      zone,
      name: timeZoneName(zone),
      ...readingIn(zone),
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
            <p class="flex items-baseline gap-2">
              <span
                class="font-bold text-gray-900 tabular-nums dark:text-gray-100"
                >{row.time}</span
              >
              {#if row.shift}
                <span class="text-xs text-muted">{row.shift}</span>
              {/if}
            </p>
            <span class="truncate text-xs text-faint" title={row.zone}
              >{row.name}</span
            >
          </div>
          <ShareButton
            url={shareUrl(row.zone)}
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
    added={zones}
    {place}
    {homeZone}
    reading={(zone) => {
      const { time, shift } = readingIn(zone);
      return shift ? `${time} ${shift}` : time;
    }}
    onadd={add}
  />
</section>
