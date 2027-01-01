<script lang="ts">
  import { onMount, type Component } from "svelte";
  import {
    Cloud,
    CloudFog,
    CloudLightning,
    CloudMoon,
    CloudRain,
    CloudSnow,
    CloudSun,
    Moon,
    Sun,
    Wind,
  } from "@lucide/svelte";
  import { horizonTime } from "@horizon-time/core";
  import { buildTimeline, fractionThrough, type Agenda } from "@/lib/agenda";
  import {
    forecastOver,
    type Forecast,
    type StretchForecast,
  } from "@/lib/forecast";
  import { ForecastReply } from "@/lib/api-replies";
  import { readingText } from "@/lib/horizon-pair";

  /**
   * An agenda along the sky it happens under (lib/agenda.ts): down the page
   * in time, the sky's own colour at each moment in a ribbon beside it, the
   * crossings and the whole hours of Horizon Time in the margin, and each
   * thing on the agenda as a card beside the stretch of sky it fills.
   * Rendered on the server, since the agenda and its sky are fixed; once in
   * the browser it adds where now is on the ribbon, and,
   * given where to ask, the weather forecast over each card's stretch.
   */
  const {
    agenda,
    title,
    subtitle,
    forecastPath,
  }: {
    agenda: Agenda;
    title: string;
    subtitle: string;
    /** Where the forecast over the agenda's place is served
        (lib/forecast.ts's `Forecast`); none is shown without it. */
    forecastPath?: string;
  } = $props();

  // svelte-ignore state_referenced_locally
  const timeline = buildTimeline(agenda);

  /** A map of an address, searched for as written. */
  const mapLink = (address: string) =>
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
  const rows = timeline.rows;

  const MINUTE_MS = 60 * 1000;

  /** Null until the page is in the browser, so the server's render, which
      can't know now, matches the first one there. */
  let now = $state<Date | null>(null);

  /** Now at the agenda's place, for the "now" mark on the sky. */
  const reading = $derived(now && horizonTime(now, agenda.place));

  const nowMark = $derived.by(() => {
    const at = now;
    if (!at) return null;
    const row = rows.findIndex(({ from, to }) => at >= from && at < to);
    const found = rows[row];
    return found ? { row, at: fractionThrough(found, at) } : null;
  });

  /* Repaints when the now mark's reading next changes, or within a minute,
     re-aimed each time rather than run as an interval, which would drift. */
  $effect(() => {
    if (!now) return;
    const next = Math.min(
      reading?.changesAt.getTime() ?? Infinity,
      now.getTime() + MINUTE_MS,
    );
    const timer = setTimeout(
      () => (now = new Date()),
      Math.max(0, next - Date.now()),
    );
    return () => clearTimeout(timer);
  });

  /** The forecast, once it has come; it stays as it was if a later ask
      fails, which a forecast an hour old is better than nothing. */
  let forecast = $state<Forecast | null>(null);
  let forecastAsked = 0;

  /** How often the forecast is asked for again while the page is open: as
      often as the site's edge keeps a new one. */
  const FORECAST_EVERY_MS = 30 * MINUTE_MS;

  async function askForecast() {
    if (!forecastPath) return;
    forecastAsked = Date.now();
    try {
      const response = await fetch(forecastPath);
      if (response.ok)
        forecast = ForecastReply.safeParse(await response.json()).data ?? null;
    } catch {
      // Offline, or the service is down: the cards go on without it.
    }
  }

  onMount(() => {
    now = new Date();
    askForecast();
    const forecastTimer = setInterval(askForecast, FORECAST_EVERY_MS);
    /* Background timers are throttled, so a tab coming back catches up. */
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      now = new Date();
      if (Date.now() - forecastAsked > FORECAST_EVERY_MS) askForecast();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      clearInterval(forecastTimer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  });

  /** A reading at the agenda's place, `1:05 tilset`, or an empty string
      where the sun doesn't bracket the moment. */
  function readingAt(instant: Date) {
    const reading = horizonTime(instant, agenda.place);
    return reading ? readingText(reading) : "";
  }

  /** Keeps each reading on one line, and a dash with what it follows, so a
      line breaks between readings, never inside one: `1:00 pastrise –` and
      `3:00 pastrise`, not `1:00 pastrise – 3:00` and `pastrise`. */
  const unbroken = (text: string) =>
    text
      .replace(
        /(\d+:\d{2}|solar) (pastrise|tilset|pastset|tilrise|noon)/g,
        "$1\u00a0$2",
      )
      .replace(/ –/g, "\u00a0–");

  /** The glyph for a stretch's sky, the sun or the moon by its time of day. */
  function skyGlyph({ sky, daytime }: StretchForecast): Component {
    switch (sky) {
      case "clear":
        return daytime ? Sun : Moon;
      case "partly":
        return daytime ? CloudSun : CloudMoon;
      case "rain":
        return CloudRain;
      case "snow":
        return CloudSnow;
      case "storm":
        return CloudLightning;
      case "fog":
        return CloudFog;
      case "wind":
        return Wind;
      case "cloudy":
        return Cloud;
    }
  }

  /** `41–45°F · Mostly Cloudy · 20% rain`. */
  function weatherText({
    low,
    high,
    forecast,
    precipitation,
    sky,
  }: StretchForecast) {
    const temperature = low === high ? `${low}°F` : `${low}–${high}°F`;
    return [
      temperature,
      forecast,
      precipitation
        ? `${precipitation}% chance of ${sky === "snow" ? "snow" : "rain"}`
        : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
</script>

<main class="mx-auto w-full max-w-3xl px-4 py-10 text-ink sm:px-8 sm:py-16">
  <header class="flex flex-col gap-2">
    <h1 class="font-bitter text-4xl font-semibold tracking-tight sm:text-5xl">
      {title}
    </h1>
    <p class="max-w-prose text-sm text-muted">{subtitle}</p>
    {#if forecast}
      <p class="text-xs text-muted">
        Forecasts from the National Weather Service, updated {readingAt(
          new Date(forecast.updated),
        )}.
      </p>
    {/if}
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
              <p class="title">{unbroken(label.title)}</p>
              {#each label.detail as line, k (k)}
                <p class="detail">{unbroken(line)}</p>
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
          {#if row.skip}
            <!-- The hours cut from a night: a gap in the sky, cut across at
                 either end, as an axis is broken. -->
            <div
              class="skip-gap"
              style:top="{row.skip.from * 100}%"
              style:height="{(row.skip.to - row.skip.from) * 100}%"
            >
              {#each ["top", "bottom"] as side (side)}
                <svg
                  class="cut {side}"
                  viewBox="0 0 24 6"
                  preserveAspectRatio="none"
                >
                  <polyline
                    points="0,3 3,0.5 7,5.5 11,0.5 15,5.5 19,0.5 24,4"
                  />
                </svg>
              {/each}
            </div>
          {/if}
          {#each row.ticks as at, j (j)}
            <span class="tick" style:top="{at * 100}%"></span>
          {/each}
          {#each row.labels as label, j (j)}
            {#if label.kind === "sunrise" || label.kind === "sunset"}
              <span class="horizon" style:top="{label.at * 100}%"></span>
            {:else if label.kind === "zenith" || label.kind === "nadir"}
              <span class="{label.kind}-dot" style:top="{label.at * 100}%"
              ></span>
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
              class:rest={span.rest}
              style:--sky="linear-gradient(to bottom, {row.sky})"
            >
              {#if span.lead}
                <p class="lead">{span.lead}</p>
              {/if}
              <h3 class="text-sm leading-5 font-bold text-balance">
                {span.title}
              </h3>
              <p
                class="font-bitter text-[0.9375rem] leading-5 font-semibold tabular-nums"
              >
                {unbroken(span.when)}
              </p>
              {#if forecast}
                {@const weather = forecastOver(
                  forecast,
                  span.from.instant,
                  span.end,
                )}
                {#if weather}
                  {@const Glyph = skyGlyph(weather)}
                  <p
                    class="mt-0.5 flex items-start gap-1.5 text-xs leading-4 text-muted tabular-nums"
                  >
                    <Glyph class="size-3.5 shrink-0" strokeWidth={2} />
                    <span>{weatherText(weather)}</span>
                  </p>
                {/if}
              {/if}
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
              {#if span.place || span.link}
                <p
                  class="mt-1.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-xs leading-4"
                >
                  {#if span.place}
                    <span class="address">{span.place.address}</span>
                    <a
                      href={mapLink(span.place.address)}
                      target="_blank"
                      rel="noopener">Map</a
                    >
                  {/if}
                  {#if span.link}
                    <a href={span.link.href} target="_blank" rel="noopener"
                      >{span.link.label}</a
                    >
                  {/if}
                </p>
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
            <span class="now-label"
              >now · {reading ? readingText(reading) : ""}</span
            >
          </div>
        {/if}
      </div>
    {/each}
  </div>
</main>

<style>
  .timeline {
    /* The page's ground (pages/unlisted/retreat.astro), which a cut is drawn in. */
    --paper: #f3efe8;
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
  .margin-label.skip {
    font-family: var(--font-bitter);
    font-style: italic;
    color: var(--color-faint);
  }
  .margin-label.hour {
    font-family: var(--font-bitter);
    color: var(--color-faint);
  }
  .margin-label p {
    text-wrap: balance;
  }
  .margin-label:is(.sunrise, .sunset, .zenith, .nadir, .milestone) .title {
    font-weight: 700;
    color: var(--color-ink);
  }
  .margin-label:is(.zenith, .nadir) .detail {
    font-family: var(--font-bitter);
  }
  .margin-label.milestone .detail {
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

  .skip-gap {
    position: absolute;
    left: -0.35rem;
    right: -0.35rem;
    background: var(--paper);
  }
  /* The axis carried across the gap, dotted, as a line that goes on unseen. */
  .skip-gap::before {
    content: "";
    position: absolute;
    top: 0.45rem;
    bottom: 0.45rem;
    left: 50%;
    border-left: 2px dotted hsl(var(--ink) / 0.35);
    transform: translateX(-50%);
  }
  .cut {
    position: absolute;
    left: 0;
    width: 100%;
    height: 0.55rem;
    overflow: visible;
  }
  .cut.top {
    top: -0.275rem;
  }
  .cut.bottom {
    bottom: -0.275rem;
  }
  .cut polyline {
    fill: none;
    stroke: var(--paper);
    stroke-width: 3.5px;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }

  /* The sun at its highest, and at its lowest under the horizon: a sun on
     the sky, and the same sun hollow. */
  .zenith-dot,
  .nadir-dot {
    position: absolute;
    left: 50%;
    width: 0.6rem;
    height: 0.6rem;
    margin: -0.3rem 0 0 -0.3rem;
    border-radius: 50%;
  }
  .zenith-dot {
    background: #fff6d8;
    box-shadow:
      0 0 0 1.5px #f2b53c,
      0 0 8px 2px rgb(255 214 120 / 0.8);
  }
  .nadir-dot {
    box-shadow: 0 0 0 1.5px rgb(255 255 255 / 0.7);
  }

  /* The marks on the sky stand above the rows after theirs, since a mark
     where two rows meet is drawn at the end of the first. */
  .horizon,
  .zenith-dot,
  .nadir-dot,
  .milestone-dot {
    z-index: 1;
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
  /* A sleep: as tall as its words, at the top of its short row, since its
     length isn't drawn to scale. */
  .card.rest {
    height: auto;
    background: rgb(255 255 255 / 0.35);
    box-shadow: 0 0 0 1px rgb(0 0 0 / 0.05);
  }
  .card.tentative {
    background: rgb(255 255 255 / 0.35);
    box-shadow: none;
    outline: 1.5px dashed hsl(var(--ink) / 0.28);
    outline-offset: -1.5px;
  }

  /* No word left alone on a card's last line. */
  .card :is(p, li) {
    text-wrap: pretty;
  }

  .lead {
    font-size: 0.625rem;
    line-height: 1rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--color-muted);
  }
  .address {
    padding: 0 0.3rem;
    border-radius: 0.3rem;
    background: rgb(0 0 0 / 0.05);
    font-variant-numeric: tabular-nums;
    user-select: all;
  }
  .card a {
    font-weight: 700;
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .notes {
    padding-left: 1rem;
    list-style: disc;
  }
  .notes li::marker {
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
    .timeline {
      --paper: #0c0e14;
    }
    .card {
      background: rgb(255 255 255 / 0.07);
      box-shadow: 0 0 0 1px rgb(255 255 255 / 0.08);
    }
    .card:is(.tentative, .rest) {
      background: rgb(255 255 255 / 0.03);
    }
    .address {
      background: rgb(255 255 255 / 0.08);
    }
    .ribbon {
      box-shadow:
        inset 1px 0 0 rgb(255 255 255 / 0.08),
        inset -1px 0 0 rgb(255 255 255 / 0.08);
    }
  }
</style>
