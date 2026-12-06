<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import { Search } from "@lucide/svelte";
  import type { CityIndex, CityMatch } from "@/lib/cities";
  import { cityRegion } from "@/lib/city";
  import { formatCoordinates } from "@/lib/coordinates";

  /* A city chosen by name, from every place of 1,000 people or more, for
     the planner to plan in: a search field whose matches list beneath it as
     they are typed, each with the moment's time there, and any of them
     chosen by a click or Enter. Opened on request, so the field takes focus
     as it appears. Drawn and driven as the WAI-ARIA combobox pattern: focus stays in
     the field while the arrow keys move through the matches, so typing can
     go on at any point.

     The cities are fetched once the page has loaded (HorizonTimeConverter),
     so they are usually here before the first key; if not, the first search
     asks for them, and its matches follow when they arrive.

     Before anything is typed, the list's place is the reader's own location
     (`own`), the one place not found by name. */

  let {
    current,
    reading,
    onchoose,
    onclose,
    own,
  }: {
    /** Whether a city is the one the planner already reads in. */
    current: (city: CityMatch) => boolean;
    /** The moment as it falls in a city: its time there, said briefly. */
    reading: (city: CityMatch) => string;
    onchoose: (city: CityMatch) => void;
    /** Escape pressed with nothing typed: the search is put away. */
    onclose: () => void;
    /** The reader's own location, offered while nothing is typed. */
    own?: Snippet;
  } = $props();

  const id = $props.id();
  const LIMIT = 8;

  let query = $state("");
  let index = $state.raw<CityIndex | null>(null);
  let search = $state.raw<typeof import("@/lib/cities") | null>(null);
  let failed = $state(false);
  let loading: Promise<void> | null = null;
  let field: HTMLInputElement;

  onMount(() => field.focus());

  /** The cities, asked for if they haven't come yet. A failure is shown,
      and the next keystroke asks again. */
  function load() {
    if (index) return;
    failed = false;
    loading ??= import("@/lib/cities")
      .then(async (cities) => {
        const loaded = await cities.loadCities();
        search = cities;
        index = loaded;
      })
      .catch(() => {
        failed = true;
      })
      .finally(() => (loading = null));
  }

  const matches = $derived(
    index && search && query.trim()
      ? search.searchCities(index, query, LIMIT)
      : [],
  );

  /** Where each match is, as listed: its region and country, and its
      coordinates too where another match would read the same — two San
      Franciscos in the Philippines are told apart by where they are. */
  const whereabouts = $derived.by(() => {
    const regions = matches.map((city) => cityRegion(city));
    return matches.map((city, i) =>
      regions.some(
        (region, j) =>
          j !== i && region === regions[i] && matches[j].name === city.name,
      )
        ? `${regions[i]} · ${formatCoordinates(city.latitude, city.longitude)}`
        : regions[i],
    );
  });

  /** The match the arrow keys are on, or -1 for none. */
  let active = $state(-1);
  /** Whether the matches are showing: from typing until one is chosen or
      Escape is pressed. */
  let open = $state(false);
  const expanded = $derived(open && matches.length > 0);

  function choose(city: CityMatch | undefined) {
    if (!city || current(city)) return;
    onchoose(city);
    query = "";
    active = -1;
    open = false;
  }

  function onkeydown(event: KeyboardEvent) {
    switch (event.key) {
      case "ArrowDown":
        open = true;
        active = matches.length ? (active + 1) % matches.length : -1;
        break;
      case "ArrowUp":
        open = true;
        active = matches.length
          ? (active - 1 + matches.length) % matches.length
          : -1;
        break;
      case "Enter":
        // With none picked out, Enter takes the likeliest.
        if (expanded) choose(matches[Math.max(active, 0)]);
        break;
      case "Escape":
        if (expanded) open = false;
        else if (query) query = "";
        else onclose();
        active = -1;
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  const status = $derived.by(() => {
    if (!query.trim()) return null;
    if (failed) return "Couldn't load the list of cities. Type to try again.";
    if (!index) return "Loading cities…";
    if (!matches.length) return "No city by that name.";
    return null;
  });
</script>

<div class="flex flex-col gap-2">
  <div class="relative">
    <Search
      size={16}
      class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
      aria-hidden="true"
    />
    <input
      type="text"
      role="combobox"
      class="field pl-9"
      placeholder="Search for a city"
      autocomplete="off"
      spellcheck="false"
      aria-label="Search for a city to plan in"
      aria-autocomplete="list"
      aria-controls="{id}-matches"
      aria-expanded={expanded}
      aria-activedescendant={expanded && active >= 0
        ? `${id}-match-${active}`
        : undefined}
      bind:this={field}
      bind:value={query}
      onfocus={load}
      oninput={() => {
        load();
        open = true;
        active = -1;
      }}
      {onkeydown}
    />
  </div>

  <ul
    id="{id}-matches"
    role="listbox"
    aria-label="Cities"
    class="flex flex-col"
    hidden={!expanded}
  >
    {#each expanded ? matches : [] as city, i (`${city.name}@${city.latitude},${city.longitude}`)}
      {@const already = current(city)}
      <!-- The keys are the field's, as the combobox pattern has it: focus
           never leaves the field, so an option takes only the pointer. -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <li
        id="{id}-match-{i}"
        role="option"
        aria-selected={i === active}
        aria-disabled={already || undefined}
        class="flex cursor-pointer items-baseline gap-2 rounded-md px-3 py-1.5 text-sm aria-disabled:cursor-default {i ===
        active
          ? 'bg-gray-100 dark:bg-gray-800'
          : 'hover:bg-gray-50 dark:hover:bg-gray-800/60'}"
        onpointerdown={(event) => event.preventDefault()}
        onclick={() => choose(city)}
        onpointermove={() => (active = i)}
      >
        <span class="min-w-0 flex-1">
          <span class="font-semibold text-gray-900 dark:text-gray-100"
            >{city.name}</span
          >
          <span class="text-muted">{whereabouts[i]}</span>
        </span>
        <span class="shrink-0 text-xs text-faint tabular-nums">
          {already ? "Current" : reading(city)}
        </span>
      </li>
    {/each}
  </ul>

  {#if own && !query.trim()}{@render own()}{/if}

  <p class="text-sm text-muted" role="status">{status ?? ""}</p>
</div>
