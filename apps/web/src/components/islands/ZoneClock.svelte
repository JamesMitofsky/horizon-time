<script lang="ts" module>
  import type { HorizonLabel } from "@horizon-time/core";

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
    /** Where the city is and the clock it keeps: `UT, United States ·
        Mountain Time, GMT−7`. */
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
  import { ChevronDown } from "@lucide/svelte";
  import HorizonTimeField from "@/components/islands/HorizonTimeField.svelte";

  /* The clock the planner's moment is read on: a city, with the moment's
     wall-clock time there and its Horizon reading under its sky, either of
     which sets the moment. Named in words: the city's name, the clock it
     keeps, and the date there. With a calendar to pick another date, the
     date opens it, inside the card, and picking a day closes it again. */

  let {
    view,
    ontime,
    onreading,
    actions,
    footer,
    calendar,
  }: {
    view: ClockView;
    /** A wall-clock time typed in, as `HH:MM`. */
    ontime: (time: string) => void;
    /** A Horizon reading typed in. */
    onreading: (reading: ClockReading) => void;
    /** Buttons at the end of the clock's heading. */
    actions?: Snippet;
    /** What follows the readings: the place they are taken at. */
    footer?: Snippet;
    /** A calendar for picking the clock's date, shown under the readings
        while its date is pressed, and handed the means to close itself. */
    calendar?: Snippet<[close: () => void]>;
  } = $props();

  const id = $props.id();

  /** Whether the calendar is open. */
  let picking = $state(false);
  let dateButton = $state<HTMLButtonElement>();
  let calendarBox = $state<HTMLDivElement>();

  /* Opening puts focus on the date picked, as a date picker does, so the
     arrow keys move through the grid straight away. */
  async function openCalendar() {
    picking = true;
    await tick();
    calendarBox
      ?.querySelector<HTMLButtonElement>('button[tabindex="0"]')
      ?.focus();
  }

  /** Closes the calendar, handing focus back to the date if it was inside,
      so it isn't left on a button that no longer exists. */
  function closeCalendar() {
    const inside = calendarBox?.contains(document.activeElement);
    picking = false;
    if (inside) dateButton?.focus();
  }

  const caption = "text-xs font-semibold tracking-wide text-muted uppercase";
</script>

<section
  class="flex flex-col gap-4 rounded-lg border border-gray-200 bg-white px-4 py-4 dark:border-gray-800 dark:bg-gray-900"
  aria-labelledby="{id}-name"
>
  <div class="flex items-start gap-3">
    <div class="flex min-w-0 flex-1 flex-col">
      <h2
        id="{id}-name"
        class="truncate text-lg text-gray-900 dark:text-gray-100"
      >
        {view.name}
      </h2>
      <p class="text-xs text-faint">{view.detail}</p>
    </div>
    {#if actions}
      <div class="flex shrink-0 items-center gap-2">{@render actions()}</div>
    {/if}
  </div>

  <div class="grid gap-4 sm:grid-cols-2">
    <div class="flex min-w-0 flex-col gap-1.5">
      <span id="{id}-local" class={caption}>Local Time</span>
      <!-- Typed in, segment by segment, with no picker: Chromium's clock
           button, the one engine that draws one, is hidden. The native
           appearance is dropped because iOS Safari themes a time input
           with a minimum width of its own, which outlasts `w-full` and
           pushes the field past its card on a narrow screen. -->
      <input
        type="time"
        class="field appearance-none [&::-webkit-calendar-picker-indicator]:hidden"
        aria-labelledby="{id}-name {id}-local"
        value={view.time}
        oninput={(e) => {
          const match = /^(\d{2}):(\d{2})/.exec(e.currentTarget.value);
          if (match) ontime(`${match[1]}:${match[2]}`);
        }}
      />
      {#if calendar}
        <button
          bind:this={dateButton}
          type="button"
          class="inline-flex items-center gap-1 self-start rounded text-sm text-muted transition-colors hover:text-gray-900 focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:outline-none dark:hover:text-gray-100 dark:focus-visible:ring-gray-500"
          aria-expanded={picking}
          aria-controls="{id}-calendar"
          onclick={() => (picking ? closeCalendar() : openCalendar())}
        >
          {view.date}
          <ChevronDown
            size={14}
            class="transition-transform {picking ? 'rotate-180' : ''}"
            aria-hidden="true"
          />
        </button>
      {:else}
        <p class="text-sm text-muted">{view.date}</p>
      {/if}
    </div>

    <div class="flex min-w-0 flex-col gap-1.5">
      <span id="{id}-horizon" class={caption}>Horizon Time</span>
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

  {#if calendar && picking}
    <!-- Escape closes it from anywhere inside, as it would a popup. -->
    <div
      bind:this={calendarBox}
      id="{id}-calendar"
      class="min-w-0 sm:w-xs"
      role="presentation"
      onkeydown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        closeCalendar();
      }}
    >
      {@render calendar(closeCalendar)}
    </div>
  {/if}

  {#if view.note}
    <p class="text-sm text-red-700 dark:text-red-400" role="status">
      {view.note}
    </p>
  {/if}

  {#if footer}{@render footer()}{/if}
</section>
