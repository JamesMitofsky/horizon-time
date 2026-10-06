<script lang="ts">
  import { buildingGlyph, printerCategoryStyle } from "@/lib/map-icons";
  import {
    printerState as s,
    CAMPUSES,
  } from "@/lib/island-state/printers.svelte";

  // The legend and campus buttons for `PrinterMap.svelte`, rendered outside its
  // loading frame so the frame's pre-rendered picture covers the map and nothing
  // else. Everything it touches lives in the shared state module.

  function campusJump(c: (typeof CAMPUSES)[number]) {
    s.activeCampus = c.name;
    s.destination = null;
    s.map?.flyTo({ center: [c.lng, c.lat], zoom: c.zoom, duration: 1000 });
  }

  // Same badge the map draws, at legend size — both come from `map-icons`, so a
  // colour change cannot land on one and miss the other.
  const legendCircle = (category: string) => {
    const { backgroundColor, iconColor, opacity } =
      printerCategoryStyle(category);
    return `<div style="background:${backgroundColor};opacity:${opacity}" class="w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0">${buildingGlyph(category, iconColor, 12)}</div>`;
  };

  // Categories as they are spelled in the data — the legend has no labels of its
  // own, so a category that gets renamed there cannot go stale here.
  const OPEN_LEGEND = ["Academic", "Student Center"];
  const RESTRICTED_LEGEND = [
    "Law, Medicine, & Public Health",
    "Residence Halls",
  ];
</script>

<!-- Legend -->
<div class="mb-6 rounded-lg bg-gray-50 p-4 dark:bg-gray-800">
  <div class="mb-3 flex items-center justify-between">
    <h3 class="text-lg font-semibold text-gray-800 dark:text-gray-200">
      Building Access
    </h3>
    <label class="flex cursor-pointer items-center">
      <input type="checkbox" bind:checked={s.showRestricted} class="sr-only" />
      <div class="relative">
        <div
          class={`block h-6 w-11 rounded-full ${s.showRestricted ? "bg-accent" : "bg-gray-300 dark:bg-gray-600"}`}
        ></div>
        <div
          class={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform ${s.showRestricted ? "translate-x-5" : ""}`}
        ></div>
      </div>
      <span class="ml-3 text-sm text-gray-600 dark:text-gray-400"
        >Show Potentially Restricted</span
      >
    </label>
  </div>
  <div class="grid grid-cols-1 gap-4 text-sm md:grid-cols-2">
    <div>
      <h4 class="mb-2 font-medium text-gray-700 dark:text-gray-300">
        Open to All GW Students
      </h4>
      <div class="space-y-1">
        {#each OPEN_LEGEND as category}
          <div class="flex items-center gap-2">
            {@html legendCircle(category)}
            <span class="text-gray-600 dark:text-gray-400">{category}</span>
          </div>
        {/each}
      </div>
    </div>
    <div>
      <h4 class="mb-2 font-medium text-gray-700 dark:text-gray-300">
        Potentially Restricted Access
      </h4>
      <div class="space-y-1">
        {#each RESTRICTED_LEGEND as category}
          <div class="flex items-center gap-2">
            {@html legendCircle(category)}
            <span class="text-gray-600 dark:text-gray-400">{category}</span>
          </div>
        {/each}
      </div>
    </div>
  </div>
</div>

<div class="mb-4 flex flex-wrap gap-3">
  {#each CAMPUSES as campus}
    <button
      onclick={() => campusJump(campus)}
      class={`rounded-lg px-4 py-2 text-sm font-semibold transition-all ${
        s.activeCampus === campus.name
          ? "bg-accent text-white shadow-lg"
          : "bg-gray-200 text-gray-800 hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600"
      }`}
    >
      {campus.name}
    </button>
  {/each}

  {#if s.destination}
    <button
      onclick={() => (s.destination = null)}
      class="flex items-center gap-2 rounded-lg bg-red-500 px-4 py-2 text-sm font-semibold text-white hover:bg-red-600"
    >
      Clear Route
    </button>
  {/if}
</div>

{#if s.locationError}
  <div
    class="mb-4 rounded-lg border border-yellow-200 bg-yellow-50 p-3 dark:border-yellow-800 dark:bg-yellow-900/20"
  >
    <p class="text-sm text-yellow-800 dark:text-yellow-200">
      {s.locationError}
    </p>
  </div>
{/if}
