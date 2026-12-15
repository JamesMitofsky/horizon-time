<script lang="ts">
  import { ChevronLeft, ChevronRight } from "@lucide/svelte";
  import { tick } from "svelte";
  import {
    addLocalDays,
    parseLocalDate,
    toLocalDateValue,
  } from "@/lib/local-date";

  /* A month grid for picking one date, drawn in the page rather than as a
     native `<input type="date">`'s popup. Keyboard handling follows the
     WAI-ARIA date grid pattern, except that selection follows focus: picking
     a date here is cheap and undoable, so moving to a day selects it. A day
     chosen outright, by a click, Enter or Space, is also told to `onpick`,
     so whatever opened the grid can close it. The arrows either side of
     the grid page through months without selecting anything, so looking
     ahead doesn't move the moment the page is showing. */

  let {
    value,
    today,
    onselect,
    onpick,
  }: {
    /** The selected date, as `YYYY-MM-DD`. */
    value: string;
    /** Today's date, as `YYYY-MM-DD` — given rather than read off the
        browser's clock, because it is today in the zone the dates are
        picked in, which need not be the browser's. Kept current by the
        caller, so a page left open past midnight moves it on. */
    today: string;
    onselect: (value: string) => void;
    /** After a day is chosen outright, rather than moved to by arrow key. */
    onpick?: (value: string) => void;
  } = $props();

  const id = $props.id();

  /** The same day of the month `n` months away, clamped to that month's end. */
  const addMonths = (d: Date, n: number) => {
    const length = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate();
    return new Date(
      d.getFullYear(),
      d.getMonth() + n,
      Math.min(d.getDate(), length),
    );
  };
  const monthOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);

  const locale = new Intl.DateTimeFormat().resolvedOptions().locale;

  /** The locale's week: which day it starts on and which days are its
      weekend. `Intl.Locale#getWeekInfo` isn't in every engine yet (older
      engines exposed it as a `weekInfo` getter), so this falls back to a
      week starting on Sunday with Saturday and Sunday off. Days count
      ISO-style, 1 = Monday through 7 = Sunday. */
  const weekInfo = (() => {
    try {
      const l = new Intl.Locale(locale);
      const info: unknown =
        "getWeekInfo" in l && typeof l.getWeekInfo === "function"
          ? l.getWeekInfo()
          : "weekInfo" in l
            ? l.weekInfo
            : undefined;
      if (typeof info !== "object" || info === null) return undefined;
      const { firstDay, weekend } = info as Partial<
        Record<"firstDay" | "weekend", unknown>
      >;
      return {
        firstDay: typeof firstDay === "number" ? firstDay : undefined,
        weekend:
          Array.isArray(weekend) &&
          weekend.every((d): d is number => typeof d === "number")
            ? weekend
            : undefined,
      };
    } catch {
      return undefined;
    }
  })();
  /** The locale's first day of the week, as `Date#getDay` counts (0 = Sunday). */
  const firstDay = (weekInfo?.firstDay ?? 7) % 7;
  /** The locale's weekend days, as `Date#getDay` counts. Not always Saturday
      and Sunday: much of the Middle East rests Friday and Saturday. */
  const weekend = new Set((weekInfo?.weekend ?? [6, 7]).map((d) => d % 7));
  /** How many days into its displayed week a date falls. */
  const column = (d: Date) => (d.getDay() - firstDay + 7) % 7;

  const monthFormat = new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
  });
  const dayFormat = new Intl.DateTimeFormat(locale, { dateStyle: "full" });
  const weekdays = Array.from({ length: 7 }, (_, i) => {
    // 2023-01-01 was a Sunday.
    const d = new Date(2023, 0, 1 + ((firstDay + i) % 7));
    return {
      short: d.toLocaleDateString(locale, { weekday: "narrow" }),
      long: d.toLocaleDateString(locale, { weekday: "long" }),
    };
  });

  const selected = $derived(parseLocalDate(value));

  /* The month on screen: the selection's, until the arrows page away from
     it. Paging writes over the derived value, and a new selection — a day
     picked in the month paged to, or moved to by keyboard — derives it
     afresh, so the grid always comes back to the day chosen. */
  let view = $derived(monthOf(selected ?? parseLocalDate(today) ?? new Date()));
  const page = (n: number) => (view = addMonths(view, n));

  /* Always six weeks, so moving between months never changes the grid's
     height and shoves the rest of the page up and down. */
  const weeks = $derived.by(() => {
    const first = addLocalDays(view, -column(view));
    return Array.from({ length: 6 }, (_, w) => {
      const start = addLocalDays(first, w * 7);
      return {
        start,
        days: Array.from({ length: 7 }, (_, i) => addLocalDays(start, i)),
      };
    });
  });

  /** The one day Tab lands on: the selection, if it is in the month being
      shown, or else the first of that month. A selection elsewhere may not
      be in the grid at all, and Tab would then skip it. */
  const tabStop = $derived(
    toLocalDateValue(
      selected &&
        selected.getFullYear() === view.getFullYear() &&
        selected.getMonth() === view.getMonth()
        ? selected
        : view,
    ),
  );

  const arrow =
    "button-base size-8 justify-center rounded-full border-white/60 bg-white/30 text-muted shadow-[inset_0_1px_0_rgb(255_255_255/0.6),0_2px_8px_-4px_rgb(30_50_80/0.25)] backdrop-blur-md hover:bg-white/55 hover:text-ink dark:border-white/10 dark:bg-white/5 dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.08)] dark:hover:bg-white/10";

  async function onkeydown(e: KeyboardEvent, day: Date) {
    let target: Date;
    switch (e.key) {
      case "ArrowLeft":
        target = addLocalDays(day, -1);
        break;
      case "ArrowRight":
        target = addLocalDays(day, 1);
        break;
      case "ArrowUp":
        target = addLocalDays(day, -7);
        break;
      case "ArrowDown":
        target = addLocalDays(day, 7);
        break;
      case "Home":
        target = addLocalDays(day, -column(day));
        break;
      case "End":
        target = addLocalDays(day, 6 - column(day));
        break;
      case "PageUp":
        target = addMonths(day, e.shiftKey ? -12 : -1);
        break;
      case "PageDown":
        target = addMonths(day, e.shiftKey ? 12 : 1);
        break;
      default:
        return;
    }
    e.preventDefault();
    // The grid may be about to re-render onto another month, so focus is
    // moved by date rather than by keeping hold of the day's button. The
    // table itself stays put.
    const grid = (e.currentTarget as HTMLElement).closest("table");
    const next = toLocalDateValue(target);
    onselect(next);
    await tick();
    grid
      ?.querySelector<HTMLButtonElement>(`button[data-date="${next}"]`)
      ?.focus();
  }
</script>

<div class="flex flex-col gap-2">
  <p
    id="{id}-month"
    class="text-center text-sm font-semibold text-gray-900 dark:text-gray-100"
    aria-live="polite"
  >
    {monthFormat.format(view)}
  </p>

  <!-- The arrows flank the grid, centred on its height. -->
  <div class="flex items-center gap-2">
    <button
      type="button"
      class={arrow}
      aria-label="Previous month"
      onclick={() => page(-1)}
    >
      <ChevronLeft size={16} aria-hidden="true" />
    </button>

    <table
      role="grid"
      aria-labelledby="{id}-month"
      class="min-w-0 flex-1 table-fixed border-collapse"
    >
      <thead>
        <tr>
          {#each weekdays as weekday (weekday.long)}
            <th
              scope="col"
              abbr={weekday.long}
              class="pb-1 text-xs font-medium text-faint">{weekday.short}</th
            >
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each weeks as { start, days } (start.getTime())}
          <tr>
            {#each days as day (day.getTime())}
              {@const dayValue = toLocalDateValue(day)}
              {@const isSelected = dayValue === value}
              <!-- Days outside the month shown, and days already gone, are
                 drawn back alike; both can still be picked. -->
              {@const muted =
                day.getMonth() !== view.getMonth() || dayValue < today}
              <!-- Weekends sit on a faint wash of the foreground colour,
                   thinned by alpha rather than a fixed grey so it reads on
                   every sky behind the grid, day or night. -->
              {@const isWeekend = weekend.has(day.getDay())}
              <td class="p-0.5" aria-selected={isSelected}>
                <button
                  type="button"
                  data-date={dayValue}
                  tabindex={dayValue === tabStop ? 0 : -1}
                  aria-label={dayFormat.format(day)}
                  aria-current={dayValue === today ? "date" : undefined}
                  onclick={() => {
                    onselect(dayValue);
                    onpick?.(dayValue);
                  }}
                  onkeydown={(e) => onkeydown(e, day)}
                  class="h-9 w-full rounded-md text-sm tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:outline-none dark:focus-visible:ring-gray-500 {isSelected
                    ? 'bg-gray-900 font-semibold text-white dark:bg-gray-100 dark:text-gray-900'
                    : `hover:bg-white/45 dark:hover:bg-white/10 ${
                        isWeekend ? 'bg-foreground/5' : ''
                      } ${muted ? 'text-faint' : 'text-ink'}`} {dayValue ===
                    today && !isSelected
                    ? 'font-semibold underline decoration-2 underline-offset-4'
                    : ''}"
                >
                  {day.getDate()}
                </button>
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>

    <button
      type="button"
      class={arrow}
      aria-label="Next month"
      onclick={() => page(1)}
    >
      <ChevronRight size={16} aria-hidden="true" />
    </button>
  </div>
</div>
