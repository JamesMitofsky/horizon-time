<script lang="ts">
  import { LocateFixed } from "@lucide/svelte";
  import type { ViewerLocation } from "@/lib/viewer-location.svelte";

  /** Names the place the readings are taken at, with the one control for
      changing it: the device's own location. Nothing is named while no place
      is known — the control alone is the way to supply one — and the control
      goes once the device's location is the one in use, having nothing left
      to offer. */
  let { location }: { location: ViewerLocation } = $props();
</script>

<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
  {#if location.label}
    <span
      class="text-sm text-gray-500 dark:text-gray-400"
      title={location.source === "approximate"
        ? "Approximated from your IP address"
        : location.source === "device"
          ? "Your device's location"
          : undefined}>{location.label}</span
    >
  {/if}
  {#if location.source !== "device"}
    <button
      type="button"
      onclick={location.locate}
      disabled={location.locating}
      class="inline-flex items-center gap-1 rounded-md border border-gray-200 px-2 py-0.5 text-xs text-gray-400 transition-colors hover:border-gray-300 hover:bg-gray-50 hover:text-gray-700 focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:outline-none disabled:opacity-50 dark:border-gray-800 dark:text-gray-500 dark:hover:border-gray-700 dark:hover:bg-gray-900 dark:hover:text-gray-300 dark:focus-visible:ring-gray-500"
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
  {/if}
</div>
