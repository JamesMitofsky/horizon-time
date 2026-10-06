<script lang="ts">
  import type { PublicPodcastEpisode } from "@/lib/favorite-podcasts";
  import { Search, ChevronDown, Check, X, ArrowUpRight } from "@lucide/svelte";

  let { episodes }: { episodes: PublicPodcastEpisode[] } = $props();

  let selectedShow = $state("All");
  let selectedTag = $state("All");
  let query = $state("");
  let sortDir = $state<"desc" | "asc">("desc");
  let showDropdownOpen = $state(false);
  let showSearch = $state("");
  let tagDropdownOpen = $state(false);
  let tagSearch = $state("");

  // Shows, most episodes first.
  const allShows = $derived.by(() => {
    const counts: Record<string, number> = {};
    for (const e of episodes) counts[e.show] = (counts[e.show] ?? 0) + 1;
    const sorted = [...new Set(episodes.map((e) => e.show))].sort(
      (a, b) => (counts[b] ?? 0) - (counts[a] ?? 0),
    );
    return ["All", ...sorted];
  });

  const textFiltered = $derived.by(() => {
    const q = query.toLowerCase();
    return episodes.filter(
      (e) =>
        !q ||
        e.name.toLowerCase().includes(q) ||
        e.show.toLowerCase().includes(q) ||
        e.summary?.toLowerCase().includes(q) ||
        e.thoughts?.toLowerCase().includes(q),
    );
  });

  const allTags = $derived.by(() => {
    const counts: Record<string, number> = {};
    for (const e of episodes)
      for (const t of e.tags ?? []) counts[t] = (counts[t] ?? 0) + 1;
    return [
      "All",
      ...Object.keys(counts).sort((a, b) => counts[b] - counts[a]),
    ];
  });

  const showCounts = $derived.by(() => {
    const counts: Record<string, number> = { All: textFiltered.length };
    for (const e of textFiltered) counts[e.show] = (counts[e.show] ?? 0) + 1;
    return counts;
  });

  const tagCounts = $derived.by(() => {
    const counts: Record<string, number> = { All: textFiltered.length };
    for (const e of textFiltered)
      for (const t of e.tags ?? []) counts[t] = (counts[t] ?? 0) + 1;
    return counts;
  });

  const filtered = $derived.by(() => {
    let base =
      selectedShow === "All"
        ? textFiltered
        : textFiltered.filter((e) => e.show === selectedShow);
    if (selectedTag !== "All")
      base = base.filter((e) => e.tags?.includes(selectedTag));
    return sortDir === "asc" ? [...base].reverse() : base;
  });

  function clickOutside(node: HTMLElement, cb: () => void) {
    const handler = (e: MouseEvent) => {
      if (!node.contains(e.target as Node)) cb();
    };
    document.addEventListener("mousedown", handler);
    return {
      destroy: () => document.removeEventListener("mousedown", handler),
    };
  }

  function formatRelativeDate(dateStr?: string): string {
    if (!dateStr) return "";
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    const now = new Date();
    const totalDays = Math.floor((now.getTime() - d.getTime()) / 86400000);
    const totalMonths =
      (now.getFullYear() - d.getFullYear()) * 12 +
      (now.getMonth() - d.getMonth());
    if (totalMonths < 1) {
      if (totalDays < 7)
        return totalDays <= 0
          ? "today"
          : `${totalDays} day${totalDays !== 1 ? "s" : ""} ago`;
      const weeks = Math.floor(totalDays / 7);
      return `${weeks} week${weeks !== 1 ? "s" : ""} ago`;
    }
    const years = Math.floor(totalMonths / 12);
    const months = totalMonths % 12;
    const parts: string[] = [];
    if (years > 0) parts.push(`${years} year${years !== 1 ? "s" : ""}`);
    if (months > 0) parts.push(`${months} month${months !== 1 ? "s" : ""}`);
    return parts.join(" ") + " ago";
  }

  function clearFilters() {
    selectedShow = "All";
    selectedTag = "All";
    query = "";
  }
</script>

<div class="mx-auto flex max-w-2xl flex-col gap-5">
  <!-- Search -->
  <div class="relative mt-4">
    <Search
      size={16}
      class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-gray-400 dark:text-gray-500"
    />
    <input
      type="text"
      bind:value={query}
      placeholder="Search episodes, shows, notes…"
      class="w-full rounded-md border border-gray-200 bg-white py-2 pr-4 pl-9 text-sm text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-gray-400 focus:outline-none dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:placeholder-gray-500 dark:focus:ring-gray-500"
    />
  </div>

  <!-- Filters -->
  <div class="flex flex-wrap items-center gap-2">
    <!-- Show filter -->
    <div
      class="relative w-fit"
      use:clickOutside={() => {
        showDropdownOpen = false;
        showSearch = "";
      }}
    >
      <button
        onclick={() => {
          showDropdownOpen = !showDropdownOpen;
          showSearch = "";
        }}
        class="inline-flex items-center gap-2 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800"
      >
        {selectedShow === "All" ? "All shows" : selectedShow}
        <span
          class="text-[11px] font-semibold text-gray-500 tabular-nums dark:text-gray-400"
        >
          {selectedShow === "All"
            ? `${Object.keys(showCounts).length - 1} shows`
            : `${showCounts[selectedShow] ?? 0} ep`}
        </span>
        <ChevronDown
          size={12}
          class={`text-gray-400 transition-transform ${showDropdownOpen ? "rotate-180" : ""}`}
        />
      </button>
      {#if showDropdownOpen}
        <div
          class="absolute top-full left-0 z-20 mt-1 w-64 overflow-hidden rounded-md border border-gray-200 bg-white shadow-lg dark:border-gray-700 dark:bg-gray-900"
        >
          <div class="relative border-b border-gray-100 dark:border-gray-800">
            <Search
              size={13}
              class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-gray-400"
            />
            <!-- svelte-ignore a11y_autofocus -->
            <input
              autofocus
              type="text"
              bind:value={showSearch}
              placeholder="Search shows…"
              class="w-full bg-transparent py-2 pr-3 pl-8 text-sm text-gray-900 placeholder-gray-500 focus:outline-none dark:text-gray-100 dark:placeholder-gray-400"
            />
          </div>
          <ul class="max-h-60 overflow-y-auto">
            {#each allShows.filter((s) => s === "All" || s
                  .toLowerCase()
                  .includes(showSearch.toLowerCase())) as show}
              <li>
                <button
                  onclick={() => {
                    selectedShow =
                      show === selectedShow && show !== "All" ? "All" : show;
                    showDropdownOpen = false;
                    showSearch = "";
                  }}
                  class="flex w-full items-center justify-between px-3 py-2 text-sm text-gray-700 transition-colors hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-800"
                >
                  <span class="flex items-center gap-2">
                    {#if selectedShow === show}
                      <Check
                        size={12}
                        class="shrink-0 text-gray-900 dark:text-white"
                      />
                    {:else}
                      <span class="w-3 shrink-0"></span>
                    {/if}
                    {show === "All" ? "All shows" : show}
                  </span>
                  <span
                    class="text-[11px] font-semibold text-gray-500 tabular-nums dark:text-gray-400"
                  >
                    {show === "All"
                      ? `${Object.keys(showCounts).length - 1} shows`
                      : `${showCounts[show] ?? 0} ep`}
                  </span>
                </button>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
    </div>

    <!-- Tag filter -->
    <div
      class="relative w-fit"
      use:clickOutside={() => {
        tagDropdownOpen = false;
        tagSearch = "";
      }}
    >
      <button
        onclick={() => {
          tagDropdownOpen = !tagDropdownOpen;
          tagSearch = "";
        }}
        class="inline-flex items-center gap-2 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800"
      >
        {selectedTag === "All" ? "All tags" : selectedTag}
        <span
          class="text-[11px] font-semibold text-gray-500 tabular-nums dark:text-gray-400"
        >
          {selectedTag === "All"
            ? `${Object.keys(tagCounts).length - 1} tags`
            : `${tagCounts[selectedTag] ?? 0} ep`}
        </span>
        <ChevronDown
          size={12}
          class={`text-gray-400 transition-transform ${tagDropdownOpen ? "rotate-180" : ""}`}
        />
      </button>
      {#if tagDropdownOpen}
        <div
          class="absolute top-full left-0 z-20 mt-1 w-56 overflow-hidden rounded-md border border-gray-200 bg-white shadow-lg dark:border-gray-700 dark:bg-gray-900"
        >
          <div class="relative border-b border-gray-100 dark:border-gray-800">
            <Search
              size={13}
              class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-gray-400"
            />
            <!-- svelte-ignore a11y_autofocus -->
            <input
              autofocus
              type="text"
              bind:value={tagSearch}
              placeholder="Search tags…"
              class="w-full bg-transparent py-2 pr-3 pl-8 text-sm text-gray-900 placeholder-gray-500 focus:outline-none dark:text-gray-100 dark:placeholder-gray-400"
            />
          </div>
          <ul class="max-h-60 overflow-y-auto">
            {#each allTags.filter((t) => t === "All" || t
                  .toLowerCase()
                  .includes(tagSearch.toLowerCase())) as tag}
              <li>
                <button
                  onclick={() => {
                    selectedTag =
                      tag === selectedTag && tag !== "All" ? "All" : tag;
                    tagDropdownOpen = false;
                    tagSearch = "";
                  }}
                  class="flex w-full items-center justify-between px-3 py-2 text-sm text-gray-700 transition-colors hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-800"
                >
                  <span class="flex items-center gap-2">
                    {#if selectedTag === tag}
                      <Check
                        size={12}
                        class="shrink-0 text-gray-900 dark:text-white"
                      />
                    {:else}
                      <span class="w-3 shrink-0"></span>
                    {/if}
                    {tag === "All" ? "All tags" : tag}
                  </span>
                  <span
                    class="text-[11px] font-semibold text-gray-500 tabular-nums dark:text-gray-400"
                  >
                    {tag === "All"
                      ? `${Object.keys(tagCounts).length - 1} tags`
                      : `${tagCounts[tag] ?? 0} ep`}
                  </span>
                </button>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
    </div>

    {#if selectedShow !== "All" || selectedTag !== "All" || query}
      <button
        onclick={clearFilters}
        class="inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-gray-100 dark:hover:bg-gray-800"
        title="Clear filters"
      >
        <X size={16} class="text-gray-400 dark:text-gray-500" />
      </button>
    {/if}
  </div>

  <!-- Count + sort -->
  <div class="flex items-center justify-between">
    <p class="text-sm text-gray-500 dark:text-gray-400">
      {filtered.length} episode{filtered.length !== 1 ? "s" : ""}
      {#if selectedShow !== "All"}· {selectedShow}{/if}
      {#if selectedTag !== "All"}· {selectedTag}{/if}
    </p>
    <button
      onclick={() => (sortDir = sortDir === "desc" ? "asc" : "desc")}
      class="text-xs text-gray-500 transition-colors hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300"
    >
      {sortDir === "desc" ? "newest first ↓" : "oldest first ↑"}
    </button>
  </div>

  <!-- Episode list -->
  <div class="flex flex-col gap-3">
    {#each filtered as ep (ep.name + ep.show)}
      <div
        class="flex flex-col gap-2 rounded-lg border border-gray-200 bg-white px-4 py-3 dark:border-gray-800 dark:bg-gray-900"
      >
        <div class="flex items-start justify-between gap-4">
          <span class="text-sm font-extrabold text-gray-900 dark:text-gray-100">
            {#if ep.link}
              <a
                href={ep.link}
                target="_blank"
                rel="noreferrer noopener"
                class="underline-offset-2 hover:underline"
                title={ep.summary}
              >
                {ep.name}<ArrowUpRight
                  size={13}
                  class="mb-0.5 ml-0.5 inline opacity-50"
                />
              </a>
            {:else}
              <span title={ep.summary}>{ep.name}</span>
            {/if}
          </span>
          <div class="flex shrink-0 flex-col items-end gap-1 text-right">
            <p class="text-xs text-gray-500 dark:text-gray-400">{ep.show}</p>
            <p class="text-[11px] text-gray-400 dark:text-gray-500">
              {formatRelativeDate(ep.dateAdded)}
            </p>
            {#if ep.tags && ep.tags.length > 0}
              <div class="flex flex-wrap justify-end gap-1">
                {#each ep.tags as tag}
                  <span
                    class="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-700 dark:bg-gray-800 dark:text-gray-200"
                    >{tag}</span
                  >
                {/each}
              </div>
            {/if}
          </div>
        </div>
        {#if ep.thoughts}
          <p
            class="text-sm leading-relaxed whitespace-pre-line text-gray-700 dark:text-gray-300"
          >
            {ep.thoughts}
          </p>
        {/if}
      </div>
    {/each}
  </div>
</div>
