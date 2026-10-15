<script lang="ts">
  import { onMount } from "svelte";
  import { Plus } from "@lucide/svelte";
  import {
    MAP_COLUMNS,
    MAP_ROWS,
    buildTimeZoneMap,
    cellAt,
    cellsPath,
    zoneMark,
    zoneOfCell,
    type Cell,
    type TimeZoneMap,
  } from "@/lib/time-zone-map";
  import { timeZoneName } from "@/lib/time-zone-name";
  import { canonicalTimeZone } from "@/lib/zoned-time";
  import type { Place } from "@/lib/viewer-location.svelte";

  /* A zone chosen by where it is: a world map with every zone on it, where
     choosing a place shows the whole of the zone it falls in before it is
     added. The zones already added stay shaded, and the planner's own place
     is marked, so the map shows where each clock is kept from where the
     moment is planned. Pointer or keyboard: arrow keys move the point
     chosen across the map, as a click puts it down. */

  let {
    added,
    place,
    homeZone,
    reading,
    onadd,
  }: {
    /** The zones already added, shaded on the map. */
    added: readonly string[];
    /** Where the moment is planned, marked on the map. */
    place: Place | null;
    /** The planner's own zone, which there is no call to add. */
    homeZone: string;
    /** A zone's time for the moment on screen, as its row would show it. */
    reading: (zone: string) => string;
    onadd: (zone: string) => void;
  } = $props();

  /** Arrow keys' steps, in cells: 2°, and 10° with Shift. */
  const STEP = 4;
  const LEAP = 20;

  const id = $props.id();

  let map = $state.raw<TimeZoneMap | null>(null);
  /** The coastlines, which the zones are clipped to. */
  let land = $state("");

  /* The lookup's map of every zone's shape is the better part of the script
     a live page loads, so it is fetched as `ViewerLocation` fetches it, on
     its own (the two share the one download), and the land with it. The
     map is built once both are here; until then its frame holds its place. */
  onMount(() => {
    let cancelled = false;
    void Promise.all([
      import("@photostructure/tz-lookup"),
      import("@/lib/world-land"),
    ]).then(([{ default: lookup }, { landCells, landPath }]) => {
      if (cancelled) return;
      const path = landPath();
      map = buildTimeZoneMap(lookup, landCells(path));
      land = path;
    });
    return () => (cancelled = true);
  });

  /** The point chosen, by a click or the arrow keys. */
  let chosen = $state<Cell | null>(null);
  /** The point under a mouse, which shows its zone before it is chosen. */
  let hovered = $state<Cell | null>(null);

  const zoneAt = (cell: Cell | null) =>
    map && cell ? zoneOfCell(map, cell) : null;
  const selected = $derived(zoneAt(chosen));
  const pointedAt = $derived(zoneAt(hovered));

  const addedArea = $derived(
    map ? cellsPath(map, (zone) => added.includes(zone)) : "",
  );
  const pointedArea = $derived(
    map && pointedAt && pointedAt !== selected
      ? cellsPath(map, (zone) => zone === pointedAt)
      : "",
  );
  const selectedArea = $derived(
    map && selected ? cellsPath(map, (zone) => zone === selected) : "",
  );

  /* Where each added zone is marked, kept as found: finding it scans the
     whole map, and a zone's place on it never changes. */
  const marks = new Map<string, Cell | null>();
  const addedMarks = $derived(
    map
      ? added.flatMap((zone) => {
          if (!marks.has(zone)) marks.set(zone, zoneMark(map!, zone));
          const mark = marks.get(zone);
          return mark ? [{ zone, ...mark }] : [];
        })
      : [],
  );
  const placeMark = $derived(
    place ? cellAt(place.latitude, place.longitude) : null,
  );

  const centre = (cell: Cell) => ({
    cx: cell.column + 0.5,
    cy: cell.row + 0.5,
  });

  function cellFrom(event: MouseEvent): Cell {
    const box = (event.currentTarget as Element).getBoundingClientRect();
    const clamp = (n: number, size: number) =>
      Math.min(size - 1, Math.max(0, Math.floor(n)));
    return {
      column: clamp(
        ((event.clientX - box.left) / box.width) * MAP_COLUMNS,
        MAP_COLUMNS,
      ),
      row: clamp(((event.clientY - box.top) / box.height) * MAP_ROWS, MAP_ROWS),
    };
  }

  const status = $derived.by(() => {
    if (!selected) return null;
    if (selected === canonicalTimeZone(homeZone))
      return "The planner's own zone";
    if (added.includes(selected)) return "Added";
    return null;
  });

  function add() {
    if (selected && !status) onadd(selected);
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
    chosen = {
      column: (from.column + move[0] + MAP_COLUMNS) % MAP_COLUMNS,
      row: Math.min(MAP_ROWS - 1, Math.max(0, from.row + move[1])),
    };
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
      onclick={(event) => (chosen = cellFrom(event))}
      onpointermove={(event) => {
        if (event.pointerType === "mouse") hovered = cellFrom(event);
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
          {#each addedMarks as mark (mark.zone)}
            <circle
              {...centre(mark)}
              r="4"
              class="fill-ink/70 stroke-white stroke-2 dark:stroke-gray-900"
            />
          {/each}
          {#if placeMark}
            <circle
              {...centre(placeMark)}
              r="6"
              class="fill-ink stroke-white stroke-[2.5] dark:stroke-gray-900"
            />
          {/if}
          {#if chosen}
            <circle
              {...centre(chosen)}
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
        <span class="text-muted tabular-nums">{reading(selected)}</span>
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
