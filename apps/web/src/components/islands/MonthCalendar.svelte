<script lang="ts">
  import { tick } from "svelte";
  import { Contrast, Sun, SunDim } from "@lucide/svelte";
  import type { DayMark } from "@/lib/season-marks";
  import {
    addLocalDays,
    parseLocalDate,
    toLocalDateValue,
  } from "@/lib/local-date";

  /* An always-open month grid for picking one date, in place of a native
     `<input type="date">`, whose calendar only exists while its popup is open.
     Keyboard handling follows the WAI-ARIA date grid pattern, except that
     selection follows focus: picking a date here is cheap and undoable, so
     there is no separate "confirm" step to make the user take.

     Days with a mark, the equinoxes and solstices, carry a dot, and the
     month's marks are named beneath the grid, so the dot never has to be
     deciphered. */

  let {
    value,
    today,
    marks = new Map(),
    onselect,
  }: {
    /** The selected date, as `YYYY-MM-DD`. */
    value: string;
    /** Today's date, as `YYYY-MM-DD` — given rather than read off the
        browser's clock, because it is today in the zone the dates are
        picked in, which need not be the browser's. Kept current by the
        caller, so a page left open past midnight moves it on. */
    today: string;
    /** Days to mark, by `YYYY-MM-DD`. */
    marks?: ReadonlyMap<string, DayMark>;
    onselect: (value: string) => void;
  } = $props();

  const markIcon = {
    equinox: Contrast,
    summerSolstice: Sun,
    winterSolstice: SunDim,
    solstice: Sun,
  } as const;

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

  /* The month on screen: the selection's. There is no paging away from it —
     another month comes up only by selecting a date in it, from the days
     either side of this one or by keyboard. */
  const view = $derived(
    monthOf(selected ?? parseLocalDate(today) ?? new Date()),
  );

  /* Always six weeks, so moving between months never changes the grid's
     height and shoves the rest of the page up and down. */
  const weeks = $derived.by(() => {
    const first = addLocalDays(view, -column(view));
    return Array.from({ length: 6 }, (_, w) =>
      Array.from({ length: 7 }, (_, i) => addLocalDays(first, w * 7 + i)),
    );
  });

  /** The marks in the month on screen, in order, with the day each is on,
      e.g. `Mar 20`. */
  const monthMarks = $derived(
    weeks
      .flat()
      .filter((day) => day.getMonth() === view.getMonth())
      .flatMap((day) => {
        const mark = marks.get(toLocalDateValue(day));
        return mark ? [{ day, mark }] : [];
      }),
  );
  const shortDay = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
  });

  /** The one day Tab lands on: the selection, or with none, the first of the
      month being shown. */
  const tabStop = $derived(toLocalDateValue(selected ?? view));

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
            class="pb-1 text-xs font-medium text-faint">{weekday.short}</th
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
            <!-- Days outside the month shown, and days already gone, are
                 drawn back alike; both can still be picked. -->
            {@const muted =
              day.getMonth() !== view.getMonth() || dayValue < today}
            {@const mark = marks.get(dayValue)}
            <td class="p-0.5" aria-selected={isSelected}>
              <button
                type="button"
                data-date={dayValue}
                tabindex={dayValue === tabStop ? 0 : -1}
                aria-label={mark
                  ? `${dayFormat.format(day)}, ${mark.name} at ${mark.time}`
                  : dayFormat.format(day)}
                title={mark ? `${mark.name}, ${mark.time}` : undefined}
                aria-current={dayValue === today ? "date" : undefined}
                onclick={() => onselect(dayValue)}
                onkeydown={(e) => onkeydown(e, day)}
                class="relative h-9 w-full rounded-md text-sm tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:ring-offset-1 focus-visible:outline-none dark:focus-visible:ring-gray-500 dark:focus-visible:ring-offset-gray-900 {isSelected
                  ? 'bg-gray-900 font-semibold text-white dark:bg-gray-100 dark:text-gray-900'
                  : `hover:bg-gray-100 dark:hover:bg-gray-800 ${
                      muted
                        ? 'text-gray-400 dark:text-gray-600'
                        : mark
                          ? 'font-semibold text-violet-700 dark:text-violet-300'
                          : 'text-gray-900 dark:text-gray-100'
                    }`} {dayValue === today && !isSelected
                  ? 'font-semibold underline decoration-2 underline-offset-4'
                  : ''}"
              >
                {day.getDate()}
                {#if mark}
                  <span
                    class="absolute bottom-1 left-1/2 size-1.5 -translate-x-1/2 rounded-full {isSelected
                      ? 'bg-violet-300 dark:bg-violet-600'
                      : 'bg-violet-600 dark:bg-violet-400'}"
                    aria-hidden="true"
                  ></span>
                {/if}
              </button>
            </td>
          {/each}
        </tr>
      {/each}
    </tbody>
  </table>

  {#if monthMarks.length > 0}
    <ul class="flex flex-col gap-1 text-xs text-gray-700 dark:text-gray-300">
      {#each monthMarks as { day, mark } (day.getTime())}
        {@const Icon = markIcon[mark.kind]}
        <li class="flex items-center gap-1.5">
          <Icon
            class="size-3.5 shrink-0 text-violet-600 dark:text-violet-400"
            aria-hidden="true"
          />
          <span>
            <span class="font-semibold text-gray-900 dark:text-gray-100"
              >{mark.name}</span
            >
            · {shortDay.format(day)}, {mark.time}
          </span>
        </li>
      {/each}
    </ul>
  {/if}
</div>
