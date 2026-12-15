<script lang="ts">
  // One participant's tile: a panel of the stage painted with the sky over
  // them now (shared/mosaic.ts lays the panels out), their camera inset in
  // it with the sky all round, and under the camera a band giving their
  // name, their city and Horizon Time where they are, on that sky, as the
  // site's home-base cards give them (apps/web's HomeBaseCard.svelte).
  // Under a shared screen it's a thumbnail instead, in a thin frame of that
  // sky. Tiles report their picture's size and whether it's on screen,
  // which decides the layer it pulls (C-5).
  import type { ParticipantView } from "../../shared/protocol.ts";
  import type { CallController } from "../controller.ts";
  import { MicOff } from "@lucide/svelte";
  import SunCircuit from "@horizon-time/web/components/SunCircuit.svelte";
  import { horizonPair } from "@horizon-time/web/lib/horizon-pair.ts";
  import {
    SPARKLE_PATH,
    STARS,
    glowGradient,
    glowPercents,
    skyAt,
    starCount,
  } from "@horizon-time/web/lib/sky.ts";
  import paperNoise from "@horizon-time/web/assets/sky/paper-noise.webp";
  import {
    BAND_HEIGHT,
    INSET_MAX,
    INSET_MIN,
    INSET_SHARE,
  } from "../../shared/mosaic.ts";
  import Video from "./Video.svelte";

  // A struggling connection shows as reception bars, of three: two for
  // fair, one for poor. A good one shows nothing, since a mark on every
  // tile reads as decoration and the one that matters goes unnoticed.
  const QUALITY = {
    fair: { label: "Fair connection", bars: 2, colour: "fill-amber-400" },
    poor: { label: "Poor connection", bars: 1, colour: "fill-red-500" },
  } as const;
  // Each bar's height, in a 12 × 12 box, shortest first.
  const BAR_HEIGHTS = [4, 8, 12];

  /** Where the band's words sit on the panel's sky, so its scheme is read
      from the sky behind them, as the home-base card reads its own: under
      the picture, which is centred. */
  const BAND_FOCUS = { x: 0.5, y: 0.85 };

  /** The panel's margin of sky round the picture and the band's height
      under it, as shared/mosaic.ts reckons them when laying out the
      panels. Read inside the panel, which is the size container `cqmin`
      measures. */
  const INSET = `clamp(${INSET_MIN}px, ${INSET_SHARE * 100}cqmin, ${INSET_MAX}px)`;
  const BAND = `${BAND_HEIGHT}px`;

  /** The sun's disc and halo, as the home-base card draws it. */
  const SUN =
    "background: radial-gradient(circle closest-side, #fffdf6 0 42%, rgb(255 244 214 / 0.55) 55%, rgb(255 236 196 / 0) 100%); box-shadow: 0 0 4rem 1.5rem rgb(255 238 200 / 0.35)";

  let {
    controller,
    participant: p,
    track,
    now,
    compact = false,
    speaking,
    isHost,
  }: {
    controller: CallController;
    participant: ParticipantView;
    track: MediaStreamTrack | null;
    /** The call's clock, shared by every tile (CallView.svelte). */
    now: Date;
    /** A thumbnail in the strip under a shared screen: a thin frame, and
        the band's words on the picture, since there's no room for a band. */
    compact?: boolean;
    speaking: boolean;
    isHost: boolean;
  } = $props();

  /** The picture, whose size and visibility decide the layer pulled. */
  let tile = $state<HTMLDivElement>();
  /** The panel's size, for how many stars its sky holds. */
  let panelWidth = $state(0);
  let panelHeight = $state(0);
  const stars = $derived(STARS.slice(0, starCount(panelWidth, panelHeight)));

  /* The picture takes its camera's shape, so it's neither cropped to the
     space the tile is given nor padded out to it: where the shapes differ,
     the page's sky shows beside the tile. Until the first frame, the
     shape the camera says it sends, where it says; else a landscape
     camera's. A camera turned off keeps the last shape seen. */
  let measured = $state(0);
  const aspect = $derived.by(() => {
    if (measured) return measured;
    const { width, height } = track?.getSettings() ?? {};
    return width && height ? width / height : 16 / 9;
  });
  /* The track whose first frame has played. Until then the tile keeps
     their initial rather than a black picture: a pull's media arrives a
     moment after its track, and only from the next keyframe. */
  let framed = $state<MediaStreamTrack | null>(null);
  const showing = $derived(!!track && p.cameraOn && framed === track);
  // Every snapshot brings a new participant object; the observers only
  // start over when the participant itself changes.
  const id = $derived(p.id);

  $effect(() => {
    const el = tile;
    const participantId = id;
    if (!el) return;
    // In device pixels, which is what the layer has to fill: a picture
    // 500 CSS pixels wide on a Retina screen shows 1000 of the camera's.
    let width = el.clientWidth;
    let height = el.clientHeight;
    let visible = true;
    const report = () => {
      const dpr = window.devicePixelRatio || 1;
      controller.reportTile({
        participantId,
        width: width * dpr,
        height: height * dpr,
        visible,
      });
    };
    const resize = new ResizeObserver(([entry]) => {
      ({ width, height } = entry!.contentRect);
      report();
    });
    // Moving the window to a screen of another density changes the
    // pixels without resizing anything.
    let density: MediaQueryList | undefined;
    const watchDensity = () => {
      density?.removeEventListener("change", onDensity);
      density = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      density.addEventListener("change", onDensity);
    };
    const onDensity = () => {
      watchDensity();
      report();
    };
    watchDensity();
    const intersect = new IntersectionObserver(([entry]) => {
      visible = entry!.isIntersecting;
      report();
    });
    resize.observe(el);
    intersect.observe(el);
    report();
    return () => {
      resize.disconnect();
      intersect.disconnect();
      density?.removeEventListener("change", onDensity);
      controller.reportTile({ participantId, gone: true });
    };
  });

  /* Their sky and their reading, or none where Cloudflare couldn't place
     them: a panel on the plain paper then, rather than a sky that would
     look like theirs and be someone else's. */
  const sky = $derived(p.place && skyAt(now, p.place, BAND_FOCUS));
  const pair = $derived(p.place && horizonPair(now, p.place));

  const ground = $derived(
    sky &&
      `background-color: ${sky.color}; background-image: url(${paperNoise.src}), ${glowGradient(sky.glow, glowPercents(sky.glowCentre))}`,
  );

  /* The band's words in its own sky's scheme, from the same tokens the
     site's dark scheme sets on the root (apps/web's global.css). */
  const scheme = $derived(
    sky?.scheme === "dark"
      ? "--ink: 0 0% 100%; --muted-alpha: 0.66"
      : sky
        ? "--ink: 0 0% 0%; --muted-alpha: 0.55"
        : "",
  );
</script>

{#if compact}
  <!-- A thumbnail under a shared screen: the row's height and its camera's
       width for it, in a thin frame of their sky, with their name and
       reading on the picture, since there's no room for a band. The frame
       is the thumbnail's padding and the picture its content box
       (`box-content`), so the camera's shape (`aspect-ratio`) is the
       picture's. `data-tile` is what the browser tests find it by. -->
  <div
    bind:this={tile}
    data-tile
    style:aspect-ratio={aspect}
    class={[
      "group relative isolate box-content h-[calc(100%-10px)] flex-none overflow-hidden rounded-2xl p-[5px] shadow-[0_18px_50px_-18px_rgb(30_20_10/0.45),0_2px_6px_rgb(30_20_10/0.08)] ring-2 transition-shadow",
      speaking ? "ring-emerald-400" : "ring-black/5 dark:ring-white/10",
      !sky && "paper",
    ]}
  >
    {@render skyLayer("size-[2.6rem]")}
    <div
      class="relative size-full overflow-hidden rounded-[0.7rem] bg-gray-900"
    >
      {@render picture()}
    </div>
  </div>
{:else}
  <!-- The panel: their sky filling the space the stage gives them, and a
       size container, so the picture can be sized against its width and
       its height (`cqw`, `cqh`): as wide as the panel less its margin of
       sky, unless that would make it and the band under it too tall, then
       as tall. The picture takes its camera's shape, never cropped, and the
       sky fills the rest. `data-tile` is what the browser tests find it
       by. -->
  <div
    data-tile
    bind:clientWidth={panelWidth}
    bind:clientHeight={panelHeight}
    style:--inset={INSET}
    style:--band={BAND}
    class={[
      "group [container-type:size] relative isolate grid min-h-0 min-w-0 place-items-center overflow-hidden rounded-[1.4rem] ring-2 transition-shadow",
      speaking ? "ring-emerald-400" : "ring-black/5 dark:ring-white/10",
      !sky && "paper",
    ]}
  >
    {@render skyLayer("size-[clamp(2.6rem,9cqmin,5rem)]", true)}
    <div
      class="flex flex-col"
      style:width="min(100cqw - 2 * var(--inset), {aspect} * (100cqh - 2 * var(--inset)
      - var(--band)))"
    >
      <div
        bind:this={tile}
        style:aspect-ratio={aspect}
        class="relative w-full overflow-hidden rounded-[0.95rem] bg-gray-900 shadow-[0_18px_50px_-18px_rgb(30_20_10/0.45),0_2px_6px_rgb(30_20_10/0.08)]"
      >
        {@render picture()}
      </div>
      {@render band()}
    </div>
  </div>
{/if}

<!-- Their sky: its ground and glow, the sun where the glow is centred, and
     in a panel, which is large enough for them to show, the stars, which
     come out as it darkens (apps/web's Sky.svelte, without the clouds,
     which would mostly drift behind the picture). -->
{#snippet skyLayer(sunSize: string, withStars = false)}
  {#if sky}
    <div
      class="absolute inset-0 -z-10 [background-repeat:repeat,no-repeat] transition-[background-color] duration-700 ease-out"
      style={ground}
    >
      {#if withStars}
        <div class="absolute inset-0" style:--stars={sky.stars}>
          {#each stars as star, i (i)}
            <div
              class="star"
              class:sparkle={star.sparkle}
              style:left="{star.left}%"
              style:top="{star.top}%"
              style:color={star.tint}
              style:--size="{star.size}px"
              style:--brightness={star.brightness}
            >
              <div
                class="twinkle"
                class:still={!sky.stars}
                style:--duration="{star.twinkle}s"
                style:--delay="{-star.twinkle * star.phase}s"
              >
                {#if star.sparkle}
                  <svg viewBox="-1 -1 2 2"><path d={SPARKLE_PATH} /></svg>
                {/if}
              </div>
            </div>
          {/each}
        </div>
      {/if}
      <div
        class={[
          "absolute -translate-1/2 rounded-full transition-[left,top] duration-700 ease-out",
          sunSize,
        ]}
        style:left="{sky.glowCentre.x * 100}%"
        style:top="{sky.glowCentre.y * 100}%"
        style={SUN}
      ></div>
    </div>
  {/if}
{/snippet}

<!-- The camera, or their initial with it off, and what's said over it. -->
{#snippet picture()}
  {#if track && p.cameraOn}
    <div class={["absolute inset-0", !showing && "opacity-0"]}>
      <Video
        {track}
        onaspect={(a) => (measured = a)}
        onframe={() => (framed = track)}
      />
    </div>
  {/if}
  {#if !showing}
    <div class="absolute inset-0 grid place-items-center">
      <span
        class="grid size-16 place-items-center rounded-full bg-white/10 font-bitter text-3xl font-semibold text-white/80"
      >
        {p.name.slice(0, 1).toUpperCase()}
      </span>
    </div>
  {/if}

  {#if compact || !p.micOn || p.reconnecting}
    <div
      class="absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-full bg-black/55 px-2 py-1 text-xs font-semibold text-white backdrop-blur-md"
    >
      {#if !p.micOn}
        <span title="Muted"><MicOff size="0.95em" aria-hidden="true" /></span>
      {/if}
      {#if compact}
        <span class="truncate">{p.name}</span>
        {#if pair}
          <span class="shrink-0 text-white/65 tabular-nums">
            {pair.reading.display}
            {pair.reading.label}
          </span>
        {/if}
      {/if}
      {#if p.reconnecting}<span class="text-white/60">reconnecting…</span>{/if}
    </div>
  {/if}

  <!-- Top left, since the caller's own picture, when they peek at it,
       covers the stage's top right, and with it the top right tile's
       corner. -->
  {#if isHost}
    <div class="absolute top-2 left-2 hidden gap-1 group-hover:flex">
      {#if p.micOn}
        <button
          class="rounded-full bg-black/60 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-md transition-colors hover:bg-black/80"
          onclick={() =>
            controller.host({ action: "mute", participantId: p.id })}
        >
          Mute
        </button>
      {/if}
    </div>
  {/if}
{/snippet}

<!-- The band under the picture: where the sun is in their day, who they
     are, where, and Horizon Time there now, on their sky. -->
{#snippet band()}
  <div class="flex h-(--band) items-center gap-2 px-1" style={scheme}>
    {#if pair && sky}
      <SunCircuit
        {pair}
        {now}
        ground={sky.color}
        class="size-[calc(var(--text-sm)*1.25)] shrink-0 text-ink"
      />
    {/if}
    <span class="truncate font-mulish text-xs font-bold tracking-wide text-ink">
      {p.name}
    </span>
    <!-- The city gives way before the name does. -->
    {#if p.place?.city}
      <span
        class="shrink-[8] truncate text-[calc(var(--text-xs)*0.9)] font-semibold text-muted"
      >
        {p.place.city}
      </span>
    {/if}
    {#if p.quality && p.quality !== "good"}
      {@const q = QUALITY[p.quality]}
      <!-- The unlit bars in the band's own ink, so they show on a light
           sky and a dark one alike. -->
      <span class="shrink-0" title={q.label} data-quality={p.quality}>
        <svg
          viewBox="0 0 12 12"
          class="size-[calc(var(--text-xs)*0.9)]"
          aria-hidden="true"
        >
          {#each BAR_HEIGHTS as h, i (i)}
            <rect
              x={i * 4.5}
              y={12 - h}
              width="3"
              height={h}
              rx="0.75"
              class={i < q.bars ? q.colour : "fill-ink/25"}
            />
          {/each}
        </svg>
      </span>
    {/if}
    <span class="flex-1"></span>
    {#if pair}
      <span
        class="shrink-0 font-bitter text-sm font-semibold tracking-tight text-ink tabular-nums"
      >
        {pair.reading.display}
        <span class="text-muted">{pair.reading.label}</span>
      </span>
    {/if}
  </div>
{/snippet}

<style>
  /* The stars, as the site's sky draws them (apps/web's Sky.svelte): each
     centred on its place and dimmed with the sky; the inner element
     twinkles, so the two opacities don't override each other. */
  .star {
    position: absolute;
    width: var(--size);
    height: var(--size);
    margin: calc(var(--size) / -2) 0 0 calc(var(--size) / -2);
    opacity: calc(var(--brightness) * var(--stars));
    transition: opacity 700ms ease-out;
  }

  @starting-style {
    .star {
      opacity: 0;
    }
  }

  .twinkle {
    width: 100%;
    height: 100%;
    border-radius: 50%;
    background: currentColor;
    box-shadow: 0 0 var(--size)
      color-mix(in srgb, currentColor 60%, transparent);
    animation: twinkle var(--duration) ease-in-out var(--delay) infinite;
  }

  .sparkle .twinkle {
    background: radial-gradient(
      circle closest-side,
      color-mix(in srgb, currentColor 40%, transparent),
      transparent
    );
    box-shadow: none;
    animation-name: sparkle;
  }

  .twinkle svg {
    display: block;
    width: 100%;
    height: 100%;
    fill: currentColor;
    filter: drop-shadow(0 0 1px currentColor);
  }

  /* By day the twinkling stops. */
  .twinkle.still {
    animation-play-state: paused;
  }

  @keyframes twinkle {
    0%,
    100% {
      opacity: 1;
    }
    18% {
      opacity: 0.5;
    }
    30% {
      opacity: 0.9;
    }
    52% {
      opacity: 0.65;
    }
    70% {
      opacity: 1;
    }
    84% {
      opacity: 0.4;
    }
  }

  @keyframes sparkle {
    0%,
    100% {
      opacity: 1;
      transform: scale(1) rotate(0deg);
    }
    25% {
      opacity: 0.55;
      transform: scale(0.55) rotate(12deg);
    }
    45% {
      opacity: 0.95;
      transform: scale(1.1) rotate(-4deg);
    }
    70% {
      opacity: 0.7;
      transform: scale(0.75) rotate(6deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .star {
      transition: none;
    }
    .twinkle {
      animation-play-state: paused;
    }
  }
</style>
