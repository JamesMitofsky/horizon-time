<script lang="ts">
  import { Plus } from "@lucide/svelte";
  import type { HorizonCoordinates } from "@horizon-time/core";
  import type { KeptZone } from "@/lib/kept-time-zones";
  import {
    MAP_COLUMNS,
    MAP_ROWS,
    cellAt,
    cellPlace,
    cellsPath,
    mapPlace,
    mapPoint,
    zoneOfCell,
    type Cell,
    type TimeZoneMap,
  } from "@/lib/time-zone-map";
  import { timeZoneName } from "@/lib/time-zone-name";
  import { canonicalTimeZone } from "@/lib/zoned-time";
  import type { Place } from "@/lib/viewer-location.svelte";

  /* A zone chosen by where it is: a world map with every zone on it, where
     choosing a place shows the whole of the zone it falls in before it is
     added, with the place itself, which the zone's Horizon reading is taken
     under. The zones already added stay shaded and marked where they were
     chosen, and the planner's own place is marked, so the map shows where
     each clock is kept from where the moment is planned. Pointer or
     keyboard: arrow keys move the point chosen across the map, as a click
     puts it down. */

  let {
    map,
    land,
    added,
    place,
    homeZone,
    reading,
    onadd,
  }: {
    /** The zones on the map, or null until it is built. */
    map: TimeZoneMap | null;
    /** The coastlines, as an SVG path in the map's units. */
    land: string;
    /** The zones already added, shaded on the map and marked where they
        were chosen. */
    added: readonly KeptZone[];
    /** Where the moment is planned, marked on the map. */
    place: Place | null;
    /** The planner's own zone, which there is no call to add. */
    homeZone: string;
    /** The moment as it falls in a zone at a place, as the parts of a line
        of text, each kept whole when the line wraps. */
    reading: (zone: string, at: HorizonCoordinates) => string[];
    onadd: (zone: string, at: HorizonCoordinates) => void;
  } = $props();

  /** Arrow keys' steps, in cells: 2°, and 10° with Shift. */
  const STEP = 4;
  const LEAP = 20;

  const id = $props.id();

  /** The place chosen, by a click (where it landed) or the arrow keys (the
      middle of the cell they reached). */
  let chosenPlace = $state<HorizonCoordinates | null>(null);
  const chosen = $derived(
    chosenPlace ? cellAt(chosenPlace.latitude, chosenPlace.longitude) : null,
  );
  /** The point under a mouse, which shows its zone before it is chosen. */
  let hovered = $state<Cell | null>(null);

  const zoneAt = (cell: Cell | null) =>
    map && cell ? zoneOfCell(map, cell) : null;
  const selected = $derived(zoneAt(chosen));
  const pointedAt = $derived(zoneAt(hovered));

  const addedZones = $derived(added.map(({ zone }) => zone));
  const addedArea = $derived(
    map ? cellsPath(map, (zone) => addedZones.includes(zone)) : "",
  );
  const pointedArea = $derived(
    map && pointedAt && pointedAt !== selected
      ? cellsPath(map, (zone) => zone === pointedAt)
      : "",
  );
  const selectedArea = $derived(
    map && selected ? cellsPath(map, (zone) => zone === selected) : "",
  );

  const placeMark = $derived(
    place ? cellAt(place.latitude, place.longitude) : null,
  );

  /** Where a place is drawn on the map. */
  const centre = ({ latitude, longitude }: HorizonCoordinates) => {
    const { x, y } = mapPoint(latitude, longitude);
    return { cx: x, cy: y };
  };

  /** The place under the pointer, held inside the map's frame. */
  function placeFrom(event: MouseEvent): HorizonCoordinates {
    const box = (event.currentTarget as Element).getBoundingClientRect();
    const within = (n: number, size: number) =>
      Math.min(size - 0.001, Math.max(0, n));
    return mapPlace(
      within(
        ((event.clientX - box.left) / box.width) * MAP_COLUMNS,
        MAP_COLUMNS,
      ),
      within(((event.clientY - box.top) / box.height) * MAP_ROWS, MAP_ROWS),
    );
  }

  const status = $derived.by(() => {
    if (!selected) return null;
    if (selected === canonicalTimeZone(homeZone))
      return "The planner's own zone";
    if (addedZones.includes(selected)) return "Added";
    return null;
  });

  function add() {
    if (selected && chosenPlace && !status) onadd(selected, chosenPlace);
  }

  function onkeydown(event: KeyboardEvent) {
    const by = event.shiftKey ? LEAP : STEP;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-by, 0],
      ArrowRight: [by, 0],
      ArrowUp: [0, -by],
      ArrowDown: [0, by],
    };
    if (event.key === "Enter") {
      event.preventDefault();
      add();
      return;
    }
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    /* From the planner's place the first time, where the reader most likely
       starts from; across the antimeridian rather than stopping at it, as
       the world does; and held at the map's top and bottom. */
    const from = chosen ??
      placeMark ?? { column: MAP_COLUMNS / 2, row: MAP_ROWS / 2 };
    chosenPlace = cellPlace({
      column: (from.column + move[0] + MAP_COLUMNS) % MAP_COLUMNS,
      row: Math.min(MAP_ROWS - 1, Math.max(0, from.row + move[1])),
    });
  }
</script>

<div
  class="flex flex-col gap-3 rounded-lg border border-gray-200 bg-white px-4 py-4 dark:border-gray-800 dark:bg-gray-900"
>
  <div class="relative">
    <!-- Focusable as one control, as a map is moved across rather than
         tabbed through; what it is on is announced from the line below. -->
    <div
      role="application"
      tabindex="0"
      aria-label="Time zone map"
      aria-describedby="{id}-keys {id}-chosen"
      class="block w-full cursor-crosshair rounded-sm focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:outline-none dark:focus-visible:ring-gray-500"
      {onkeydown}
      onclick={(event) => (chosenPlace = placeFrom(event))}
      onpointermove={(event) => {
        if (event.pointerType !== "mouse") return;
        const { latitude, longitude } = placeFrom(event);
        hovered = cellAt(latitude, longitude);
      }}
      onpointerleave={() => (hovered = null)}
    >
      <svg
        viewBox="0 0 {MAP_COLUMNS} {MAP_ROWS}"
        class="block h-auto w-full"
        aria-hidden="true"
      >
        <defs>
          <clipPath id="{id}-land"><path d={land} /></clipPath>
        </defs>
        <path d={land} class="fill-ink/15" />
        <g clip-path="url(#{id}-land)">
          <path d={addedArea} class="fill-ink/40" />
          <path d={pointedArea} class="fill-ink/30" />
          <path d={selectedArea} class="fill-amber-500 dark:fill-amber-400" />
        </g>
        <g>
          {#each added as kept (kept.zone)}
            {#if kept.place}
              <circle
                {...centre(kept.place)}
                r="4"
                class="fill-ink/70 stroke-white stroke-2 dark:stroke-gray-900"
              />
            {/if}
          {/each}
          {#if placeMark}
            <circle
              {...centre(place!)}
              r="6"
              class="fill-ink stroke-white stroke-[2.5] dark:stroke-gray-900"
            />
          {/if}
          {#if chosenPlace}
            <circle
              {...centre(chosenPlace)}
              r="6"
              class="fill-amber-600 stroke-white stroke-[2.5] dark:fill-amber-300 dark:stroke-gray-900"
            />
          {/if}
        </g>
      </svg>
    </div>
    {#if pointedAt && hovered}
      <!-- Names the zone under the pointer beside it, on the side of the
           pointer that keeps it on the map. -->
      <span
        class="pointer-events-none absolute rounded bg-gray-900/85 px-1.5 py-0.5 text-xs whitespace-nowrap text-white dark:bg-gray-100/90 dark:text-gray-900"
        style:left="{(hovered.column / MAP_COLUMNS) * 100}%"
        style:top="{(hovered.row / MAP_ROWS) * 100}%"
        style:translate="{hovered.column > MAP_COLUMNS * 0.7
          ? 'calc(-100% - 8px)'
          : '8px'} -120%">{timeZoneName(pointedAt)}</span
      >
    {/if}
  </div>

  <p id="{id}-keys" class="sr-only">
    Arrow keys move across the map, two degrees at a time or ten with Shift;
    Enter adds the time zone there.
  </p>

  <div class="flex min-h-9 items-center gap-3">
    <p id="{id}-chosen" class="min-w-0 flex-1 text-sm" aria-live="polite">
      {#if selected}
        <span class="font-semibold text-gray-900 dark:text-gray-100"
          >{timeZoneName(selected)}</span
        >
        <span class="text-muted tabular-nums">
          {#each reading(selected, chosenPlace!) as part, i (i)}
            {#if i}{" · "}{/if}
            <span class="whitespace-nowrap">{part}</span>
          {/each}
        </span>
        {#if status}<span class="text-xs text-faint">· {status}</span>{/if}
      {:else if chosen && map}
        <span class="text-muted">Open sea — choose a place on land.</span>
      {:else}
        <span class="text-muted">Choose a place on the map.</span>
      {/if}
    </p>
    <button
      type="button"
      class="button-icon"
      onclick={add}
      disabled={!selected || !!status}
      title={selected ? `Add ${timeZoneName(selected)}` : "Add"}
    >
      <Plus size={16} aria-hidden="true" />
      <span class="sr-only"
        >{selected ? `Add ${timeZoneName(selected)}` : "Add time zone"}</span
      >
    </button>
  </div>
</div>
