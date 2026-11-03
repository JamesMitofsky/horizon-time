<script lang="ts">
  import {
    DAY_LENGTH_EXAGGERATION,
    PLAIN_WAVE,
    WAVE_AMPLITUDE,
    WAVE_HEIGHT,
    WAVE_LINE,
    WEEKS,
    type SunDay,
    type SunWeeks,
  } from "@/lib/sun-weeks";

  /**
   * Weeks of the sun wave as a calendar (lib/sun-weeks), with the month
   * above them and a dot where now is on the wave. With no `weeks`, the same
   * rows with a plain wave and no dates or month: the page's shape before it
   * knows where the reader is, drawn on the server as the island's fallback
   * (MonthsVisualized.astro) and by the island until the place comes, so
   * nothing moves when it does.
   */
  let {
    weeks = null,
    now = null,
    timeZone = "UTC",
  }: {
    weeks?: SunWeeks | null;
    now?: Date | null;
    /** The zone the times of day in each day's description are read in. */
    timeZone?: string;
  } = $props();

  const id = $props.id();

  /* Dates are formatted in UTC, the zone `YYYY-MM-DD` is parsed in, so a
     date names its own day whatever zone the browser is in. */
  const asDate = (date: string) => new Date(`${date}T00:00:00Z`);
  const monthFormat = new Intl.DateTimeFormat(undefined, {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const monthDayFormat = new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const dayFormat = new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    timeZone: "UTC",
  });
  const fullFormat = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
  const timeFormat = $derived(
    new Intl.DateTimeFormat(undefined, {
      hour: "numeric",
      minute: "2-digit",
      timeZone,
    }),
  );

  const today = $derived(
    weeks?.weeks.flatMap((w) => w.days).find((d) => d.isToday),
  );

  /** A day's name on the grid: its number, or on the first of a month, the
      month too, so the rows say where one month gives way to the next. */
  const label = (day: SunDay) =>
    day.isToday
      ? "today"
      : (day.date.endsWith("-01") ? monthDayFormat : dayFormat)
          .format(asDate(day.date))
          .toLocaleLowerCase();

  /** What the wave shows of a day, in words: how long the sun is up, and
      from when to when. */
  const describe = (day: SunDay) => {
    const name = fullFormat.format(asDate(day.date));
    if (!day.daylight) return `${name}: no sunrise or sunset`;
    const minutes = Math.floor(
      day.daylight.reduce((sum, s) => sum + (+s.to - +s.from), 0) / 60_000,
    );
    const spans = day.daylight
      .map((s) => `${timeFormat.format(s.from)}–${timeFormat.format(s.to)}`)
      .join(", ");
    return `${name}: ${Math.floor(minutes / 60)} h ${minutes % 60} min of daylight${spans ? `, ${spans}` : ""}`;
  };

  /** Where now sits on the wave, if it's in the weeks shown. */
  const dot = $derived(now && weeks ? weeks.locate(now.getTime()) : null);

  /** Where along a week, in days, the days already gone end and those to
      come begin: today is between the two, drawn the strongest. */
  const todayAt = $derived.by(() => {
    if (!weeks) return null;
    for (const [week, { days }] of weeks.weeks.entries()) {
      const column = days.findIndex((d) => d.isToday);
      if (column !== -1) return { week, column };
    }
    return null;
  });
  const bands = (week: number) => {
    const past =
      !todayAt || week > todayAt.week
        ? 0
        : week < todayAt.week
          ? 7
          : todayAt.column;
    const future = todayAt && week === todayAt.week ? past + 1 : past;
    return [
      { key: "past", from: 0, to: past },
      { key: "today", from: past, to: future },
      { key: "future", from: future, to: 7 },
    ].filter((b) => b.to > b.from);
  };

  const rows = $derived(
    weeks ? weeks.weeks : Array.from({ length: WEEKS }, () => null),
  );
</script>

<div class="flex flex-col gap-4">
  <p
    class="text-right font-bitter text-xl font-semibold text-muted"
    class:appear={!!today}
  >
    {#if today}
      {monthFormat.format(asDate(today.date)).toLocaleLowerCase()}
    {:else}
      &nbsp;
    {/if}
  </p>

  <div class="flex flex-col gap-5 md:gap-8">
    {#each rows as week, w (w)}
      <div class="relative">
        <!-- Each day its own cell, the height of its row, so its words (and
             on a pointer, its tooltip) are over its stretch of the wave. -->
        <ol class="grid grid-cols-7">
          {#each { length: 7 }, d (d)}
            {@const day = week?.days[d]}
            <li class="flex flex-col" title={day ? describe(day) : undefined}>
              <span
                class="pl-1 text-sm font-semibold tabular-nums {day?.isToday
                  ? 'font-bold text-ink'
                  : 'text-muted'}"
                class:appear={!!day}
                aria-hidden={day ? "true" : undefined}
              >
                {day ? label(day) : " "}
              </span>
              {#if day}
                <span class="sr-only">{describe(day)}</span>
              {/if}
              <span style:height="{WAVE_HEIGHT}px"></span>
            </li>
          {/each}
        </ol>

        <!-- Drawn in days across and pixels down, stretched to the row's
             width: strokes are kept from stretching with it, and the dot,
             which would, is drawn over it instead. -->
        <svg
          class="wave pointer-events-none absolute inset-x-0 bottom-0 w-full overflow-visible"
          height={WAVE_HEIGHT}
          viewBox="0 0 7 {WAVE_HEIGHT}"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <line
            class="horizon"
            x1="0"
            x2="7"
            y1={WAVE_LINE}
            y2={WAVE_LINE}
            vector-effect="non-scaling-stroke"
          />
          {#each { length: 6 }, i (i)}
            <!-- Midnight, where one column gives way to the next. -->
            <line
              class="midnight"
              x1={i + 1}
              x2={i + 1}
              y1={WAVE_LINE - 3}
              y2={WAVE_LINE + 3}
              vector-effect="non-scaling-stroke"
            />
          {/each}
          <path
            class="night"
            d={week ? week.wave : PLAIN_WAVE}
            vector-effect="non-scaling-stroke"
          />
          {#if week}
            <g class="sun text-amber-600 appear dark:text-amber-400">
              {#each bands(w) as band (band.key)}
                <clipPath id="{id}-{w}-{band.key}">
                  <rect
                    x={band.from}
                    width={band.to - band.from}
                    y={-WAVE_HEIGHT}
                    height={WAVE_HEIGHT * 3}
                  />
                </clipPath>
                <g class={band.key} clip-path="url(#{id}-{w}-{band.key})">
                  <path class="area" d={week.daylightArea} />
                  <path
                    class="day"
                    d={week.daylight}
                    vector-effect="non-scaling-stroke"
                  />
                </g>
              {/each}
            </g>
            {#if weeks?.todayArc}
              <!-- Today's daytime set over every other day, to measure each
                   against: the days to come sink inside it as they shorten
                   and rise past it as they lengthen. -->
              <g class="today-arc appear">
                {#each week.days as day, d (day.date)}
                  {#if !day.isToday}
                    <path
                      d={weeks.todayArc}
                      transform="translate({d} 0)"
                      vector-effect="non-scaling-stroke"
                    />
                  {/if}
                {/each}
              </g>
            {/if}
          {/if}
        </svg>

        {#if dot && dot.week === w}
          <span
            class="pointer-events-none absolute inset-x-0 bottom-0"
            style:height="{WAVE_HEIGHT}px"
            aria-hidden="true"
          >
            <span
              class="absolute size-3.5 -translate-1/2 rounded-full bg-ink appear"
              style:left="{(dot.x / 7) * 100}%"
              style:top="{WAVE_LINE - WAVE_AMPLITUDE * dot.y}px"
            ></span>
          </span>
        {/if}
      </div>
    {/each}
  </div>

  <!-- Drawn whatever the weeks, so the page's fallback carries it too and
       nothing moves when the island takes over. -->
  <p class="text-xs text-faint">
    Each hump's height follows its day's length, with the change from one day to
    the next drawn {DAY_LENGTH_EXAGGERATION}× larger than it is. Sunrise and
    sunset stay true. The dashed arc is today.
  </p>
</div>

<style>
  /* The wave fades out at each end of its row, so a week reads as a stretch
     of one wave that runs on past it, as it does into the next row. */
  .wave {
    --fade: linear-gradient(
      to right,
      transparent,
      black 3%,
      black 97%,
      transparent
    );
    -webkit-mask-image: var(--fade);
    mask-image: var(--fade);
  }

  /* The line and the night in the page's ink, thinned, so they hold on
     every sky as a caption does (global.css). */
  .horizon {
    stroke: hsl(var(--ink) / 0.12);
    stroke-width: 1;
  }
  .midnight {
    stroke: hsl(var(--ink) / 0.25);
    stroke-width: 1;
  }
  .night {
    fill: none;
    stroke: hsl(var(--ink) / 0.14);
    stroke-width: 2.5;
    stroke-linejoin: round;
  }

  /* The daytime in the sun's colour: the stretch of wave above the line, and
     the ground between it and the line, so a day's light is there to be
     compared by its area as well as its width. Strongest today, softer for
     the days to come, and faint for the days gone. */
  .sun .area {
    fill: currentColor;
    fill-opacity: 0.16;
  }
  .sun .day {
    fill: none;
    stroke: currentColor;
    stroke-width: 3;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  /* Fine and broken, in the ink rather than the sun's colour, so it reads
     as a measure laid over the days rather than as another of them. */
  .today-arc path {
    fill: none;
    stroke: hsl(var(--ink) / 0.45);
    stroke-width: 1.25;
    stroke-dasharray: 3 3;
  }
  .sun .past {
    opacity: 0.35;
  }
  .sun .future {
    opacity: 0.65;
  }
</style>
