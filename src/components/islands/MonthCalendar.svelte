<script lang="ts">
  import { tick } from "svelte";
  import { ChevronLeft, ChevronRight } from "@lucide/svelte";

  /* An always-open month grid for picking one date, in place of a native
     `<input type="date">`, whose calendar only exists while its popup is open.
     Keyboard handling follows the WAI-ARIA date grid pattern, except that
     selection follows focus: picking a date here is cheap and undoable, so
     there is no separate "confirm" step to make the user take. */

  let {
    value,
    onselect,
  }: {
    /** The selected date, as `YYYY-MM-DD` in local time. */
    value: string;
    onselect: (value: string) => void;
  } = $props();

  const id = $props.id();

  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  const toValue = (d: Date) =>
    `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (v: string): Date | null => {
    const match = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(v);
    return match ? new Date(+match[1], +match[2] - 1, +match[3]) : null;
  };
  // Day arithmetic goes through the Date constructor's field overflow rather
  // than adding milliseconds, so a 23- or 25-hour day can't skip or repeat a
  // date.
  const addDays = (d: Date, n: number) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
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

  const selected = $derived(parse(value));

  /* The month on screen. It snaps back to the selection's month whenever the
     selection changes, but the month buttons can page away from it without
     changing the selected date. */
  let view = $derived(monthOf(selected ?? new Date()));

  /* Always six weeks, so paging between months never changes the grid's
     height and shoves the rest of the page up and down. */
  const weeks = $derived.by(() => {
    const first = addDays(view, -column(view));
    return Array.from({ length: 6 }, (_, w) =>
      Array.from({ length: 7 }, (_, i) => addDays(first, w * 7 + i)),
    );
  });

  /** The one day Tab lands on: the selection when it's on screen, otherwise
      the first of the month being shown. */
  const tabStop = $derived(
    selected && monthOf(selected).getTime() === view.getTime()
      ? toValue(selected)
      : toValue(view),
  );

  /* Re-read whenever the grid is rebuilt rather than once at load, so a page
     left open past midnight picks up the new "today" on its next change. */
  const today = $derived.by(() => {
    void weeks;
    return toValue(new Date());
  });

  let grid: HTMLTableElement;

  async function onkeydown(e: KeyboardEvent, day: Date) {
    let target: Date;
    switch (e.key) {
      case "ArrowLeft":
        target = addDays(day, -1);
        break;
      case "ArrowRight":
        target = addDays(day, 1);
        break;
      case "ArrowUp":
        target = addDays(day, -7);
        break;
      case "ArrowDown":
        target = addDays(day, 7);
        break;
      case "Home":
        target = addDays(day, -column(day));
        break;
      case "End":
        target = addDays(day, 6 - column(day));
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
    const next = toValue(target);
    onselect(next);
    // The grid may have just re-rendered onto another month, so focus is
    // moved by date rather than by keeping hold of an element.
    await tick();
    grid
      .querySelector<HTMLButtonElement>(`button[data-date="${next}"]`)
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
    bind:this={grid}
    role="grid"
    aria-labelledby="{id}-month"
    class="w-full table-fixed border-collapse"
  >
    <thead>
      <tr>
        {#each weekdays as weekday}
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
      {#each weeks as week}
        <tr>
          {#each week as day (day.getTime())}
            {@const dayValue = toValue(day)}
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
