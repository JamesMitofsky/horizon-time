<script lang="ts">
  import { getCategoryColor } from "@/lib/category-colors";
  import type { PublicPlace } from "@/lib/favorite-places";
  import { favoritePlacesState as s } from "@/lib/island-state/favorite-places.svelte";
  import {
    Search,
    ArrowUpRight,
    MapPin,
    Croissant,
    Coffee,
    Utensils,
    Wine,
    Landmark,
    Trees,
    BookOpen,
    Library,
    Compass,
    Flame,
  } from "@lucide/svelte";

  // The filters and the list. The map they drive is a sibling island above,
  // rendered inside its own loading frame — see `FavoritePlacesMap.svelte`, which
  // is also where `places` enters the page.

  const CATEGORY_ICONS: Record<string, typeof MapPin> = {
    Bakery: Croissant,
    Café: Coffee,
    Restaurant: Utensils,
    Bar: Wine,
    Museum: Landmark,
    "Green space": Trees,
    "Study space": BookOpen,
    Library: Library,
    "Site seeing": Compass,
    "Coffee Roaster": Flame,
  };

  const COUNTRY_LABEL: Record<string, string> = {
    FR: "France",
    DE: "Germany",
    US: "USA",
  };
  const countryLabel = (c: string) => COUNTRY_LABEL[c] ?? c;

  // Local to the list: the map does not filter on free text, and the sort order
  // is a property of the list alone.
  let query = $state("");
  let sortDir = $state<"desc" | "asc">("desc");

  // One <select> carries both halves of the location filter, so it is held as a
  // packed key here and unpacked into the two fields the map reads.
  let locKey = $state("|");
  $effect(() => {
    const [country, city] = locKey.split("|");
    s.country = country;
    s.city = city;
  });

  const allCategories = $derived.by(() =>
    [...new Set(s.places.flatMap((p) => p.categories))].sort(),
  );

  const locations = $derived.by(() => [
    ...new Map(
      s.places
        .filter((p) => p.country)
        .map((p) => [
          `${p.country}|${p.city}`,
          { country: p.country, city: p.city },
        ]),
    ).values(),
  ]);

  // Group locations by country for the <optgroup> select.
  const locationGroups = $derived.by(() => {
    const acc: Record<string, { country: string; city: string }[]> = {};
    for (const l of locations) (acc[l.country] ??= []).push(l);
    return Object.entries(acc);
  });

  const isVisited = (p: PublicPlace) => !!p.visits && p.visits !== "0";

  const textFiltered = $derived.by(() => {
    const q = query.toLowerCase();
    return s.places.filter((p) => {
      const locMatch =
        s.country === "" ||
        (p.country === s.country && (s.city === "" || p.city === s.city));
      const visitMatch =
        s.visit === "all" ||
        (s.visit === "visited" && isVisited(p)) ||
        (s.visit === "unvisited" && !isVisited(p));
      const textMatch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.city.toLowerCase().includes(q) ||
        countryLabel(p.country).toLowerCase().includes(q) ||
        p.notes?.toLowerCase().includes(q) ||
        p.categories.some((c) => c.toLowerCase().includes(q));
      return locMatch && visitMatch && textMatch;
    });
  });

  const categoryCounts = $derived.by(() => {
    const counts: Record<string, number> = { All: textFiltered.length };
    for (const p of textFiltered)
      for (const c of p.categories) counts[c] = (counts[c] ?? 0) + 1;
    return counts;
  });

  function visitRank(v?: string) {
    if (!v || v === "0") return -1;
    if (v === "Regular") return Infinity;
    const n = parseInt(v, 10);
    return isNaN(n) ? -1 : n;
  }

  const filtered = $derived.by(() => {
    const base =
      s.category === "All"
        ? textFiltered
        : textFiltered.filter((p) => p.categories.includes(s.category));
    return [...base].sort((a, b) => {
      const diff = visitRank(a.visits) - visitRank(b.visits);
      return sortDir === "desc" ? -diff : diff;
    });
  });

  function visitLabel(visits?: string) {
    if (!visits || visits === "0") return null;
    return visits === "Regular"
      ? "Regular spot"
      : `${visits} visit${visits === "1" ? "" : "s"}`;
  }
</script>

<div class="flex flex-col gap-5">
  <!-- Search -->
  <div class="relative">
    <Search
      size={16}
      class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-gray-400 dark:text-gray-500"
    />
    <input
      type="text"
      bind:value={query}
      placeholder="Search places, cities, notes…"
      class="w-full rounded-md border border-gray-200 bg-white py-2 pr-4 pl-9 text-sm text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-gray-400 focus:outline-none dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:placeholder-gray-500 dark:focus:ring-gray-500"
    />
  </div>

  <!-- Location + visit -->
  <div class="flex flex-wrap gap-2">
    <select
      bind:value={locKey}
      class="w-fit rounded-md border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-900 focus:ring-2 focus:ring-gray-400 focus:outline-none dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:focus:ring-gray-500"
    >
      <option value="|">All locations</option>
      {#each locationGroups as [countryCode, group]}
        {#if group.length <= 1}
          <option value={`${group[0].country}|${group[0].city}`}
            >{countryLabel(countryCode)}</option
          >
        {:else}
          <optgroup label={countryLabel(countryCode)}>
            <option value={`${countryCode}|`}
              >All {countryLabel(countryCode)}</option
            >
            {#each group as l}
              <option value={`${l.country}|${l.city}`}
                >{l.city || countryLabel(countryCode)}</option
              >
            {/each}
          </optgroup>
        {/if}
      {/each}
    </select>

    <select
      bind:value={s.visit}
      class="w-fit rounded-md border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-900 focus:ring-2 focus:ring-gray-400 focus:outline-none dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:focus:ring-gray-500"
    >
      <option value="visited">Visited</option>
      <option value="unvisited">Unvisited</option>
      <option value="all">All places</option>
    </select>
  </div>

  <!-- Category pills -->
  <div class="flex flex-wrap gap-2">
    {#each ["All", ...allCategories] as cat}
      {@const isActive = s.category === cat}
      {@const isAll = cat === "All"}
      {@const Icon = isAll ? null : (CATEGORY_ICONS[cat] ?? MapPin)}
      {@const color = isAll ? null : getCategoryColor(cat)}
      <button
        onclick={() =>
          (s.category = cat === s.category && cat !== "All" ? "All" : cat)}
        style={color && isActive ? `background-color:${color}` : undefined}
        class={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
          isActive
            ? "text-white " +
              (isAll ? "bg-gray-900 dark:bg-white dark:text-gray-900" : "")
            : "bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
        }`}
      >
        {#if Icon}
          <Icon
            size={13}
            style={color && !isActive ? `color:${color}` : undefined}
          />
        {/if}
        {isAll ? "All types" : cat}
        <span
          class={`text-[10px] font-semibold tabular-nums ${isActive ? "opacity-70" : "text-gray-400 dark:text-gray-500"}`}
          >{categoryCounts[cat] ?? 0}</span
        >
      </button>
    {/each}
  </div>

  <!-- Count + sort -->
  <div class="flex items-center justify-between">
    <p class="text-sm text-gray-500 dark:text-gray-400">
      {filtered.length} place{filtered.length !== 1 ? "s" : ""}
      {#if s.category !== "All"}· {s.category}{/if}
    </p>
    <button
      onclick={() => (sortDir = sortDir === "desc" ? "asc" : "desc")}
      class="text-xs text-gray-400 transition-colors hover:text-gray-700 dark:text-gray-500 dark:hover:text-gray-300"
    >
      {sortDir === "desc" ? "most visited first ↓" : "least visited first ↑"}
    </button>
  </div>

  <!-- List -->
  <div
    class="overflow-hidden rounded-lg border border-gray-200 font-mulish dark:border-gray-700"
  >
    {#if filtered.length === 0}
      <div
        class="px-4 py-8 text-center text-sm text-gray-500 dark:text-gray-400"
      >
        No places match these filters.
      </div>
    {:else}
      <ul class="divide-y divide-gray-100 dark:divide-gray-800">
        {#each filtered as place, i (place.name)}
          {@const locationLine = [place.city, countryLabel(place.country)]
            .filter(Boolean)
            .join(", ")}
          {@const vLabel = visitLabel(place.visits)}
          <li
            class={`flex gap-4 px-4 py-8 ${i % 2 === 0 ? "bg-white dark:bg-gray-900" : "bg-gray-50/50 dark:bg-gray-900/50"}`}
          >
            {#if place.categories.length > 0}
              <div
                class="flex shrink-0 flex-col items-center gap-1.5 pt-0.5 text-gray-500 dark:text-gray-400"
              >
                {#each place.categories as cat}
                  {@const Icon = CATEGORY_ICONS[cat] ?? MapPin}
                  <Icon size={22} />
                {/each}
              </div>
            {/if}
            <div class="min-w-0">
              <span
                class="text-sm font-extrabold text-gray-900 dark:text-gray-100"
              >
                {#if place.url}
                  <a
                    href={place.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    class="whitespace-nowrap underline-offset-2 hover:underline"
                  >
                    {place.name}<ArrowUpRight
                      size={13}
                      class="mb-0.5 ml-0.5 inline opacity-50"
                    />
                  </a>
                {:else}
                  {place.name}
                {/if}
              </span>
              <p
                class="mt-0 flex flex-wrap items-center gap-1 text-[11px] text-gray-400 dark:text-gray-500"
              >
                {#if locationLine}<span>{locationLine}</span>{/if}
                {#if vLabel}<span>· {vLabel}</span>{/if}
              </p>
              {#if place.notes}
                <p
                  class="mt-1.5 text-sm leading-relaxed whitespace-pre-line text-gray-700 dark:text-gray-300"
                >
                  {place.notes}
                </p>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</div>
