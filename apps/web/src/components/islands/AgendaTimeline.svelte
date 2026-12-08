<script lang="ts">
  import { onMount } from "svelte";
  import {
    buildTimeline,
    clockTime,
    type Agenda,
    type ResolvedSpan,
  } from "@/lib/agenda";
  import { horizonPair } from "@/lib/horizon-pair";

  /**
   * An agenda along the sky it happens under (lib/agenda.ts): down the page
   * in time, the sky's own colour at each moment in a ribbon beside it, the
   * crossings and the whole hours of Horizon Time in the margin, and each
   * thing on the agenda as a card beside the stretch of sky it fills.
   * Rendered on the server, since the agenda and its sky are fixed; once in
   * the browser it adds where now is, on the ribbon and in the heading.
   */
  const {
    agenda,
    title,
    subtitle,
  }: { agenda: Agenda; title: string; subtitle: string } = $props();

  // svelte-ignore state_referenced_locally
  const timeline = buildTimeline(agenda);
  const rows = timeline.rows;

  const MINUTE_MS = 60 * 1000;

  /** Null until the page is in the browser, so the server's render, which
      can't know now, matches the first one there. */
  let now = $state<Date | null>(null);

  const pair = $derived(now && horizonPair(now, agenda.place));

  const nowMark = $derived.by(() => {
    if (!now) return null;
    const row = rows.findIndex(({ from, to }) => now! >= from && now! < to);
    if (row < 0) return null;
    const { from, to } = rows[row];
    return {
      row,
      at: (now.getTime() - from.getTime()) / (to.getTime() - from.getTime()),
    };
  });

  /* Repaints when the heading's reading next changes, or within a minute,
     re-aimed each time rather than run as an interval, which would drift. */
  $effect(() => {
    if (!now) return;
    const next = Math.min(
      pair?.reading.changesAt.getTime() ?? Infinity,
      pair?.flipside.changesAt.getTime() ?? Infinity,
      now.getTime() + MINUTE_MS,
    );
    const timer = setTimeout(
      () => (now = new Date()),
      Math.max(0, next - Date.now()),
    );
    return () => clearTimeout(timer);
  });

  onMount(() => {
    now = new Date();
    /* Background timers are throttled, so a tab coming back catches up. */
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") now = new Date();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  });

  const clock = (instant: Date) => clockTime(instant, agenda.timeZone);

  /** Under a span's time as the agenda words it: the same stretch counted
      from the other ends of its phases, where it was given as readings, and
      on the house's clocks. */
  function detail({ from, to }: ResolvedSpan) {
    const clocks = [from, to].flatMap((m) => (m ? [clock(m.instant)] : []));
    const flipsides = [from, to].flatMap((m) => (m ? [m.flipside] : []));
    return flipsides.every((f) => f !== null)
      ? `${flipsides.join(" – ")} · ${clocks.join(" – ")}`
      : clocks.join(" – ");
  }
</script>

<main class="mx-auto w-full max-w-3xl px-4 py-10 text-ink sm:px-8 sm:py-16">
  <header class="flex flex-col gap-2">
    <p class="text-xs font-bold tracking-[0.18em] text-muted uppercase">
      Tentative schedule
    </p>
    <h1 class="font-bitter text-4xl font-semibold tracking-tight sm:text-5xl">
      {title}
    </h1>
    <p class="max-w-prose text-sm text-muted">{subtitle}</p>
    <p class="min-h-6 text-sm tabular-nums">
      {#if pair}
        Now at the house:
        <span class="font-bitter font-semibold">
          <time datetime={pair.reading.duration}>{pair.reading.display}</time>
          {pair.reading.label}
        </span>
        <span class="text-muted">
          ({pair.flipside.display}
          {pair.flipside.label})
        </span>
      {/if}
    </p>
  </header>

  <div class="timeline mt-10">
    <div class="row">
      <div></div>
      <div></div>
      <h2 class="day pb-3">{timeline.firstDay}</h2>
    </div>

    {#each rows as row, i (i)}
      <div
        class="row relative"
        style:grid-template-rows="minmax({row.minHeight}px, auto)"
      >
        <!-- The margin: the crossings, the hours, and the moments that
             aren't stretches, each beside its place on the sky. -->
        <div class="relative">
          {#each row.labels as label, j (j)}
            <div
              class="margin-label {label.kind}"
              style:top="calc({label.at * 100}% + {label.nudge}px)"
            >
              <p class="title">{label.title}</p>
              {#each label.detail as line, k (k)}
                <p class:clock={k === label.detail.length - 1}>{line}</p>
              {/each}
            </div>
          {/each}
        </div>

        <div
          class="ribbon relative"
          class:first={i === 0}
          class:last={i === rows.length - 1}
          class:open={row.open}
          style:background-image="linear-gradient(to bottom, {row.sky})"
        >
          {#if row.starry}
            <div
              class="stars"
              style:mask-image="linear-gradient(to bottom, {row.stars})"
            ></div>
          {/if}
          {#each row.ticks as at, j (j)}
            <span class="tick" style:top="{at * 100}%"></span>
          {/each}
          {#each row.labels as label, j (j)}
            {#if label.kind === "sunrise" || label.kind === "sunset"}
              <span class="horizon" style:top="{label.at * 100}%"></span>
            {:else if label.kind === "milestone"}
              <span class="milestone-dot" style:top="{label.at * 100}%"></span>
            {/if}
          {/each}
        </div>

        <div class="relative">
          {#if row.span}
            {@const span = row.span}
            <article
              class="card"
              class:tentative={span.tentative}
              class:open={row.open}
              style:--sky="linear-gradient(to bottom, {row.sky})"
            >
              <h3 class="text-sm leading-5 font-bold">{span.title}</h3>
              <p
                class="font-bitter text-[0.9375rem] leading-5 font-semibold tabular-nums"
              >
                {span.when}
              </p>
              <p class="text-xs leading-4 text-muted tabular-nums">
                {detail(span)}
              </p>
              {#if span.parts.length}
                <ol class="mt-1.5 flex flex-col text-xs leading-5">
                  {#each span.parts as part, j (j)}
                    <li class="flex gap-2">
                      <span
                        class="w-[4.6rem] shrink-0 font-bitter font-semibold tabular-nums"
                      >
                        {part.from}
                      </span>
                      <span class="min-w-0 flex-1">
                        {part.title}
                        <span class="text-muted tabular-nums">
                          · {part.minutes} min
                        </span>
                      </span>
                    </li>
                  {/each}
                </ol>
              {/if}
              {#if span.notes.length}
                <ul class="notes mt-1 flex flex-col text-xs leading-4">
                  {#each span.notes as note, j (j)}
                    <li>{note}</li>
                  {/each}
                </ul>
              {/if}
            </article>
          {/if}
          {#each row.midnights as midnight, j (j)}
            <h2 class="day midnight" style:top="{midnight.at * 100}%">
              {midnight.day}
            </h2>
          {/each}
        </div>

        {#if nowMark?.row === i && now}
          <div class="now" style:top="{nowMark.at * 100}%">
            <span class="now-label">now · {clock(now)}</span>
          </div>
        {/if}
      </div>
    {/each}
  </div>
</main>

<style>
  .timeline {
    --margin: 5.25rem;
    --ribbon: 1.1rem;
    --gap: 0.6rem;
  }
  @media (min-width: 40rem) {
    .timeline {
      --margin: 8.5rem;
      --ribbon: 1.75rem;
      --gap: 1rem;
    }
  }

  .row {
    display: grid;
    grid-template-columns: var(--margin) var(--ribbon) minmax(0, 1fr);
    column-gap: var(--gap);
  }

  .day {
    font-family: var(--font-bitter);
    font-size: var(--text-lg);
    line-height: 1.75rem;
    font-weight: 600;
    letter-spacing: -0.01em;
  }

  .midnight {
    position: absolute;
    left: 0;
    right: 0;
    transform: translateY(-50%);
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }
  .midnight::after {
    content: "";
    flex: 1;
    height: 1px;
    background: hsl(var(--ink) / 0.15);
  }

  .margin-label {
    position: absolute;
    right: 0;
    width: 100%;
    transform: translateY(-50%);
    text-align: right;
    font-size: 0.75rem;
    line-height: 1rem;
    color: var(--color-muted);
    font-variant-numeric: tabular-nums;
  }
  .margin-label.hour {
    font-family: var(--font-bitter);
    color: var(--color-faint);
  }
  .margin-label:is(.sunrise, .sunset) .title {
    font-weight: 700;
    color: var(--color-ink);
  }
  .margin-label.milestone .title {
    font-weight: 700;
    color: var(--color-ink);
  }
  .margin-label.milestone p:not(.title):not(.clock) {
    font-family: var(--font-bitter);
    font-weight: 600;
    color: var(--color-ink);
  }

  .ribbon {
    box-shadow:
      inset 1px 0 0 rgb(0 0 0 / 0.06),
      inset -1px 0 0 rgb(0 0 0 / 0.06);
  }
  .ribbon.first {
    border-top-left-radius: 999px;
    border-top-right-radius: 999px;
  }
  .ribbon.last:not(.open) {
    border-bottom-left-radius: 999px;
    border-bottom-right-radius: 999px;
  }
  .ribbon.open,
  .card.open {
    mask-image: linear-gradient(to bottom, #000 40%, transparent);
  }

  /* A few stars, shown as the night deepens down the row. */
  .stars {
    position: absolute;
    inset: 0;
    background-image:
      radial-gradient(circle at 30% 20%, #fff 0.6px, transparent 1.2px),
      radial-gradient(circle at 72% 55%, #fff 0.5px, transparent 1.1px),
      radial-gradient(circle at 45% 85%, #fff 0.7px, transparent 1.3px);
    background-size: 100% 2.6rem;
    opacity: 0.85;
  }

  .tick {
    position: absolute;
    left: 0;
    width: 0.4rem;
    height: 1px;
    background: rgb(255 255 255 / 0.55);
    mix-blend-mode: plus-lighter;
  }

  /* The horizon itself, where the sun crosses it: wider than the ribbon. */
  .horizon {
    position: absolute;
    left: -0.3rem;
    right: -0.3rem;
    height: 2px;
    margin-top: -1px;
    border-radius: 1px;
    background: hsl(var(--ink) / 0.7);
  }

  .milestone-dot {
    position: absolute;
    left: 50%;
    width: 0.7rem;
    height: 0.7rem;
    margin: -0.35rem 0 0 -0.35rem;
    border-radius: 50%;
    background: #fff;
    box-shadow:
      0 0 0 2px hsl(var(--ink) / 0.8),
      0 1px 4px rgb(0 0 0 / 0.3);
  }

  .card {
    position: relative;
    box-sizing: border-box;
    height: calc(100% - 4px);
    margin: 2px 0;
    padding: 0.5rem 0.75rem 0.55rem 1.05rem;
    overflow: hidden;
    border-radius: 0.9rem;
    background: rgb(255 255 255 / 0.62);
    box-shadow:
      0 0 0 1px rgb(0 0 0 / 0.06),
      0 6px 18px -10px rgb(30 20 10 / 0.35);
  }
  /* The card's own stretch of sky, down its edge. */
  .card::before {
    content: "";
    position: absolute;
    inset: 0 auto 0 0;
    width: 0.3rem;
    background: var(--sky);
  }
  .card.tentative {
    background: rgb(255 255 255 / 0.35);
    box-shadow: none;
    outline: 1.5px dashed hsl(var(--ink) / 0.28);
    outline-offset: -1.5px;
  }

  .notes li {
    position: relative;
    padding-left: 0.75rem;
  }
  .notes li::before {
    content: "–";
    position: absolute;
    left: 0;
    color: var(--color-muted);
  }

  .now {
    position: absolute;
    left: calc(var(--margin) + var(--gap) - 0.4rem);
    right: 0;
    height: 2px;
    margin-top: -1px;
    background: #e4572e;
    box-shadow: 0 0 0 1px rgb(255 255 255 / 0.5);
    z-index: 2;
    pointer-events: none;
  }
  .now::before {
    content: "";
    position: absolute;
    left: -0.3rem;
    top: -0.3rem;
    width: 0.65rem;
    height: 0.65rem;
    border-radius: 50%;
    background: #e4572e;
  }
  .now-label {
    position: absolute;
    right: 0;
    bottom: 0.25rem;
    padding: 0 0.4rem;
    border-radius: 999px;
    background: #e4572e;
    color: #fff;
    font-size: 0.6875rem;
    line-height: 1.1rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  @media (prefers-color-scheme: dark) {
    .card {
      background: rgb(255 255 255 / 0.07);
      box-shadow: 0 0 0 1px rgb(255 255 255 / 0.08);
    }
    .card.tentative {
      background: rgb(255 255 255 / 0.03);
    }
    .ribbon {
      box-shadow:
        inset 1px 0 0 rgb(255 255 255 / 0.08),
        inset -1px 0 0 rgb(255 255 255 / 0.08);
    }
  }
</style>
