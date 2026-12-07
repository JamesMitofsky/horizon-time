<script lang="ts">
  import { LocateFixed } from "@lucide/svelte";
  import type { ViewerLocation } from "@/lib/viewer-location.svelte";

  /** Names the place the readings are taken at, with the one control for
      changing it: the device's own location. Nothing is named while no place
      is known — the control alone is the way to supply one — and the control
      goes once the device's location is the one in use, having nothing left
      to offer. While the quiet look for a place is still out the control is
      hidden too, and fades in with the name once the look is over, so the
      line arrives whole rather than control first. Hidden in place rather
      than left out, since it is what gives the line its height. */
  let {
    location,
    coordinates = true,
  }: {
    location: ViewerLocation;
    /** Whether to name a place by its coordinates — the device's own
        location and a shared place. False leaves those unnamed, and names
        only the IP's guess, by its city. */
    coordinates?: boolean;
  } = $props();

  /* Coordinates are drawn as small and faint as a time zone beside its time:
     they say where the reading is taken, but nobody reads a place off them.
     A city's name is how someone recognises where they are, so it stays as
     prominent as any caption. */
  const isCoordinates = $derived(location.source !== "approximate");
  const shown = $derived(
    location.label && (coordinates || !isCoordinates) ? location.label : null,
  );
</script>

<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
  {#if shown}
    <span
      class="appear {isCoordinates
        ? 'text-xs text-faint'
        : 'text-sm text-muted'}"
      title={location.source === "approximate"
        ? "Approximated from your IP address"
        : location.source === "device"
          ? "Your device's location"
          : undefined}>{shown}</span
    >
  {/if}
  {#if location.source !== "device"}
    <!-- The same markup as the page's fallback (HorizonNow.astro), which
         shows it hidden: change one and the other. -->
    <span
      class="transition-[opacity,visibility] duration-500 ease-out motion-reduce:transition-none"
      class:invisible={location.finding}
      class:opacity-0={location.finding}
    >
      <button
        type="button"
        onclick={location.locate}
        disabled={location.locating}
        class="inline-flex items-center gap-1 rounded-md border border-current px-2 py-0.5 text-xs text-faint transition-colors hover:bg-gray-50 hover:text-gray-700 focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:outline-none disabled:opacity-50 dark:hover:bg-gray-900 dark:hover:text-gray-300 dark:focus-visible:ring-gray-500"
      >
        <LocateFixed size={12} aria-hidden="true" />
        {location.locating
          ? "Locating…"
          : location.locateFailed
            ? "Unavailable"
            : location.place
              ? "Use precise location"
              : "Use your location"}
      </button>
    </span>
  {/if}
</div>
