<script lang="ts">
  import { tick } from "svelte";
  import { ChevronLeft, ChevronRight } from "@lucide/svelte";
  import {
    addLocalDays,
    parseLocalDate,
    toLocalDateValue,
  } from "@/lib/local-date";

  /* An always-open month grid for picking one date, in place of a native
     `<input type="date">`, whose calendar only exists while its popup is open.
     Keyboard handling follows the WAI-ARIA date grid pattern, except that
     selection follows focus: picking a date here is cheap and undoable, so
     there is no separate "confirm" step to make the user take. */

  let {
    value,
    today,
    onselect,
  }: {
    /** The selected date, as `YYYY-MM-DD`. */
    value: string;
    /** Today's date, as `YYYY-MM-DD` — given rather than read off the
        browser's clock, because it is today in the zone the dates are
        picked in, which need not be the browser's. Kept current by the
        caller, so a page left open past midnight moves it on. */
    today: string;
    onselect: (value: string) => void;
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

  /** The locale's first day of the week, as `Date#getDay` counts (0 = Sunday).
      `Intl.Locale#getWeekInfo` isn't in every engine yet (older engines
      exposed it as a `weekInfo` getter), so this falls back to Sunday. */
  const firstDay = (() => {
    try {
      const l = new Intl.Locale(locale) as unknown as {
        getWeekInfo?: () => { firstDay: number };
        weekInfo?: { firstDay: number };
      };
      // `firstDay` counts ISO-style, 1 = Monday through 7 = Sunday.
      return ((l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 7) % 7;
    } catch {
      return 0;
    }
  })();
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

  /* The month on screen. It snaps back to the selection's month whenever the
     selection changes, but the month buttons can page away from it without
     changing the selected date. */
  let view = $derived(monthOf(selected ?? parseLocalDate(today) ?? new Date()));

  /* Always six weeks, so paging between months never changes the grid's
     height and shoves the rest of the page up and down. */
  const weeks = $derived.by(() => {
    const first = addLocalDays(view, -column(view));
    return Array.from({ length: 6 }, (_, w) =>
      Array.from({ length: 7 }, (_, i) => addLocalDays(first, w * 7 + i)),
    );
  });

  /** The one day Tab lands on: the selection when it's on screen, otherwise
      the first of the month being shown. */
  const tabStop = $derived(
    selected && monthOf(selected).getTime() === view.getTime()
      ? toLocalDateValue(selected)
      : toLocalDateValue(view),
  );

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

  const navButton =
    "inline-flex size-8 items-center justify-center rounded-md text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800 focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:outline-none dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-200 dark:focus-visible:ring-gray-500";
</script>

<div class="flex flex-col gap-2">
  <div class="flex items-center justify-between gap-2">
    <button
      type="button"
      class={navButton}
      aria-label="Previous month"
      onclick={() => (view = addMonths(view, -1))}
    >
      <ChevronLeft size={16} aria-hidden="true" />
    </button>
    <p
      id="{id}-month"
      class="text-sm font-semibold text-gray-900 dark:text-gray-100"
      aria-live="polite"
    >
      {monthFormat.format(view)}
    </p>
    <button
      type="button"
      class={navButton}
      aria-label="Next month"
      onclick={() => (view = addMonths(view, 1))}
    >
      <ChevronRight size={16} aria-hidden="true" />
    </button>
  </div>

  <table
    role="grid"
    aria-labelledby="{id}-month"
    class="w-full table-fixed border-collapse"
  >
    <thead>
      <tr>
        {#each weekdays as weekday (weekday.long)}
          <th
            scope="col"
            abbr={weekday.long}
            class="pb-1 text-xs font-medium text-gray-400 dark:text-gray-500"
            >{weekday.short}</th
          >
        {/each}
      </tr>
    </thead>
    <tbody>
      {#each weeks as week (week[0].getTime())}
        <tr>
          {#each week as day (day.getTime())}
            {@const dayValue = toLocalDateValue(day)}
            {@const isSelected = dayValue === value}
            {@const inMonth = day.getMonth() === view.getMonth()}
            <td class="p-0.5" aria-selected={isSelected}>
              <button
                type="button"
                data-date={dayValue}
                tabindex={dayValue === tabStop ? 0 : -1}
                aria-label={dayFormat.format(day)}
                aria-current={dayValue === today ? "date" : undefined}
                onclick={() => onselect(dayValue)}
                onkeydown={(e) => onkeydown(e, day)}
                class="h-9 w-full rounded-md text-sm tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:ring-offset-1 focus-visible:outline-none dark:focus-visible:ring-gray-500 dark:focus-visible:ring-offset-gray-900 {isSelected
                  ? 'bg-gray-900 font-semibold text-white dark:bg-gray-100 dark:text-gray-900'
                  : `hover:bg-gray-100 dark:hover:bg-gray-800 ${
                      inMonth
                        ? 'text-gray-900 dark:text-gray-100'
                        : 'text-gray-400 dark:text-gray-600'
                    }`} {dayValue === today && !isSelected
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
</div>
