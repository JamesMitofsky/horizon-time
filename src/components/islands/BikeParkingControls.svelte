<script lang="ts">
  import { Download } from "@lucide/svelte";
  import { bikeParkingState as s } from "@/lib/island-state/bike-parking.svelte";

  // The chrome for `BikeParkingMap.svelte`, rendered outside its loading frame so
  // the frame's pre-rendered picture covers the map and nothing else. Everything
  // it touches lives in the shared state module.

  function downloadCSV() {
    const headers = [
      "ID",
      "Latitude",
      "Longitude",
      "Type",
      "Capacity",
      "Covered",
      "Fee",
      "Description",
    ];
    const rows = s.items.map((p) => [
      p.id,
      p.lat,
      p.lon,
      p.tags?.bicycle_parking?.replace(/_/g, " ") || "",
      p.tags?.capacity || "",
      p.tags?.covered === "yes" ? "Yes" : "No",
      p.tags?.fee === "yes" ? "Yes" : "No",
      p.tags?.description || "",
    ]);
    const csv = [
      headers.join(","),
      ...rows.map((r) =>
        r
          .map((c) => {
            const v = String(c ?? "");
            return v.includes(",") || v.includes('"') || v.includes("\n")
              ? `"${v.replace(/"/g, '""')}"`
              : v;
          })
          .join(","),
      ),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "dc-bike-parking.csv";
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }
</script>

<div class="mb-4 flex flex-wrap gap-3">
  {#if s.destination}
    <button
      onclick={() => (s.destination = null)}
      class="flex items-center gap-2 rounded-lg bg-red-500 px-4 py-2 text-sm font-semibold text-white hover:bg-red-600"
    >
      Clear Route
    </button>
  {/if}

  <!-- Moved up from below the map: the frame owns the rectangle underneath it now,
       so all the chrome collects in one bar above it. -->
  <button
    onclick={downloadCSV}
    disabled={s.items.length === 0}
    class="flex items-center gap-2 rounded-lg bg-gray-200 px-4 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-300 disabled:opacity-50 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600"
    title="Download as CSV"
  >
    <Download size={16} /> Download CSV
  </button>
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
