<script lang="ts" module>
  import type { HorizonLabel } from "@horizon-time/core";

  export type Located = "device" | "approximate" | "shared" | "unknown";

  export interface ClockReading {
    hours: number;
    minutes: number;
    label: HorizonLabel;
  }

  /** The clock's reading of the planner's moment, worked out by the planner
      (HorizonTimeConverter), which owns the moment. */
  export interface ClockView {
    /** The city the clock is in, `Salt Lake City`, or where no city is near,
        the place itself, `42.2°N, 124.1°W`. Never the city its zone is
        named for, which can be far from the sky its reading is taken
        under. */
    name: string;
    /** How the clock's place was found, where it isn't a city chosen by
        name: the reader's device, their IP's rough guess, the sender of a
        shared moment, or not at all yet. Null for a chosen city, which needs
        no saying. */
    located: Located | null;
    /** Where the city is and its offset from GMT: `UT, United States ·
        GMT−7`. */
    detail: string;
    /** The wall-clock time as `HH:MM`, or empty while the clock shows none. */
    time: string;
    /** The same, as a reader says it: `10:00 AM`, or `—`. */
    timeText: string;
    /** The date on this clock: `Thu, Oct 29`. */
    date: string;
    /** The Horizon reading under this clock's place, or null while it has
        none. */
    reading: ClockReading | null;
    /** The same, as a reader says it: `2:16 pastrise`, or `—`. */
    readingText: string;
    /** The other half of the reading: `8:14 tilset`. */
    counterpart: string | null;
    /** Whether the Horizon field is shut, for a clock with no place to read
        the sky at yet. */
    readingDisabled: boolean;
    /** Why this clock shows a blank where a time would be. */
    note: string | null;
  }
</script>

<script lang="ts">
  import { tick, type Snippet } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { prefersReducedMotion } from "svelte/motion";
  import { fade, fly } from "svelte/transition";
  import { ChevronDown, LocateFixed, MapPin } from "@lucide/svelte";
  import HorizonTimeField from "@/components/islands/HorizonTimeField.svelte";
  import LocalTimeField from "@/components/islands/LocalTimeField.svelte";
  import TextPending from "@/components/islands/TextPending.svelte";

  /* The clock the planner's moment is read on: a city, with the moment's
     wall-clock time there and its Horizon reading under its sky, either of
     which sets the moment. Named in words: the city's name, the clock it
     keeps, and the date there. The name and the date open what changes
     them, inside the card: a search for another city under the heading, a
     calendar under the readings. One at a time, and choosing closes it. */

  let {
    view,
    ontime,
    onreading,
    actions,
    calendar,
    citySearch,
    pending = false,
  }: {
    view: ClockView;
    /** A wall-clock time typed in, as `HH:MM`. */
    ontime: (time: string) => void;
    /** A Horizon reading typed in. */
    onreading: (reading: ClockReading) => void;
    /** Icon buttons in the clock's top-right corner, at the end of its
        heading. */
    actions?: Snippet;
    /** A calendar for picking the clock's date, shown under the readings
        while its date is pressed, and handed the means to close itself. */
    calendar?: Snippet<[close: () => void]>;
    /** A search for another city to read the clock in, shown under the
        heading while its name is pressed, and handed the means to close
        itself. */
    citySearch?: Snippet<[close: () => void]>;
    /** Drawn as the clock's shape alone, before the planner knows anything
        to put in it: its name, its place and its date are bars where they
        will be (TextPending), for the page's shape on the server
        (HorizonTimeConverterPending). */
    pending?: boolean;
  } = $props();

  const id = $props.id();

  type Panel = "city" | "calendar";
  /** Which of the clock's panels is open, if one is. */
  let open = $state<Panel | null>(null);
  const triggers = $state<Partial<Record<Panel, HTMLButtonElement>>>({});
  const boxes = $state<Partial<Record<Panel, HTMLDivElement>>>({});

  /* The calendar puts focus on the date picked as it opens, as a date picker
     does, so the arrow keys move through the grid straight away. The city
     search focuses its own field. */
  async function openPanel(panel: Panel) {
    open = panel;
    await tick();
    if (panel === "calendar")
      boxes.calendar
        ?.querySelector<HTMLButtonElement>('button[tabindex="0"]')
        ?.focus();
  }

  /** Closes whichever panel is open, handing focus back to what opened it
      if focus was inside, so it isn't left on an element that is gone. */
  function closePanel() {
    if (!open) return;
    const panel = open;
    const inside = boxes[panel]?.contains(document.activeElement);
    open = null;
    if (inside) triggers[panel]?.focus();
  }

  const toggle = (panel: Panel) =>
    open === panel ? closePanel() : openPanel(panel);

  /* The place's source, said first in the detail line, so the name above
     reads as where the reader is rather than a city they chose. */
  const LOCATED: Record<Located, string> = {
    device: "Precise Location",
    approximate: "Approximate Location",
    shared: "Sender's Location",
    unknown: "Location Unknown",
  };

  /* A panel (the city search, the calendar) drops in under its trigger
     and fades out, unless the reader asks for less motion. */
  const panelIn = $derived({
    y: -6,
    duration: prefersReducedMotion.current ? 0 : 220,
    easing: cubicOut,
  });
  const panelOut = $derived({
    duration: prefersReducedMotion.current ? 0 : 120,
  });

  const trigger =
    "inline-flex max-w-full items-center gap-1 rounded transition-colors focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:outline-none dark:focus-visible:ring-gray-500";
</script>

<section
  class="flex flex-col gap-4 rounded-2xl glass-card px-4 py-4"
  aria-labelledby="{id}-name"
>
  <div class="flex items-start gap-3">
    <div class="flex min-w-0 flex-1 flex-col">
      <h2 id="{id}-name" class="text-lg text-ink">
        <!-- Truncated inside rather than on the heading, whose overflow
             would clip the button's focus ring. -->
        {#if citySearch}
          <button
            bind:this={triggers.city}
            type="button"
            class="{trigger} hover:text-muted"
            aria-expanded={open === "city"}
            aria-controls="{id}-city"
            onclick={() => toggle("city")}
          >
            <span class="truncate"
              >{#if pending}<TextPending
                  width={6}
                />{:else}{view.name}{/if}</span
            >
            <ChevronDown
              size={16}
              class="shrink-0 text-muted transition-transform {open === 'city'
                ? 'rotate-180'
                : ''}"
              aria-hidden="true"
            />
          </button>
        {:else}
          <span class="block truncate">{view.name}</span>
        {/if}
      </h2>
      <p class="text-xs text-faint">
        {#if pending}<TextPending width={14} />{/if}
        <!-- An approximate place is only marked with a tilde before it, the
             way a rough figure is; the label stays for hovering, and for a
             place with no detail to mark. -->
        {#if view.located === "approximate" && view.detail}
          <span title={LOCATED.approximate}>~{view.detail}</span>
        {:else if view.located}
          <!-- Set solid, so that lowered to sit with the text it still fits
               in the line rather than deepening it: the line is as tall in
               every state, and as the clock's shape on the server
               (HorizonTimeConverterPending). -->
          <span
            class="inline-flex items-center gap-1 align-[-0.125em] leading-none whitespace-nowrap"
          >
            {#if view.located === "shared"}
              <MapPin size={11} aria-hidden="true" />
            {:else if view.located !== "unknown"}
              <LocateFixed size={11} aria-hidden="true" />
            {/if}
            {LOCATED[view.located]}</span
          >{#if view.detail}{" · "}{/if}{view.detail}
        {:else}{view.detail}{/if}
      </p>
    </div>
    {#if actions}
      <!-- Pulled out by the icon buttons' own padding, so their glyphs sit
           in the card's corner, square with its edges. -->
      <div class="-mt-1 -mr-2 flex shrink-0 items-center gap-1">
        {@render actions()}
      </div>
    {/if}
  </div>

  {#if citySearch && open === "city"}
    <div
      bind:this={boxes.city}
      id="{id}-city"
      class="flex flex-col gap-1"
      in:fly={panelIn}
      out:fade={panelOut}
    >
      {@render citySearch(closePanel)}
    </div>
  {/if}

  <div class="grid gap-4 sm:grid-cols-2">
    <div class="flex min-w-0 flex-col gap-1.5">
      <!-- Not shown, but still the field's name, with the city's. -->
      <span id="{id}-local" class="sr-only">Local Time</span>
      <LocalTimeField
        labelledby="{id}-name {id}-local"
        value={view.time}
        onchange={ontime}
      />
      {#if calendar}
        <button
          bind:this={triggers.calendar}
          type="button"
          class="{trigger} self-start text-sm text-muted hover:text-ink"
          aria-expanded={open === "calendar"}
          aria-controls="{id}-calendar"
          onclick={() => toggle("calendar")}
        >
          {#if pending}<TextPending width={6} />{:else}{view.date}{/if}
          <ChevronDown
            size={14}
            class="transition-transform {open === 'calendar'
              ? 'rotate-180'
              : ''}"
            aria-hidden="true"
          />
        </button>
      {:else}
        <p class="text-sm text-muted">{view.date}</p>
      {/if}
    </div>

    <div class="flex min-w-0 flex-col gap-1.5">
      <span id="{id}-horizon" class="sr-only">Horizon Time</span>
      <HorizonTimeField
        labelledby="{id}-name {id}-horizon"
        disabled={view.readingDisabled}
        value={view.reading}
        onchange={onreading}
      />
      <p class="text-sm text-muted tabular-nums">
        {view.counterpart ?? " "}
      </p>
    </div>
  </div>

  {#if calendar && open === "calendar"}
    <!-- Escape closes it from anywhere inside, as it would a popup. -->
    <div
      bind:this={boxes.calendar}
      id="{id}-calendar"
      class="min-w-0 sm:w-sm"
      role="presentation"
      in:fly={panelIn}
      out:fade={panelOut}
      onkeydown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        closePanel();
      }}
    >
      {@render calendar(closePanel)}
    </div>
  {/if}

  {#if view.note}
    <p class="text-sm text-red-700 dark:text-red-400" role="status">
      {view.note}
    </p>
  {/if}
</section>
