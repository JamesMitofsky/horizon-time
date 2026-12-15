<script lang="ts">
  // One participant's tile: their camera, framed in the sky over them now,
  // with a band along its foot giving their name, their city and Horizon
  // Time where they are, on that sky, as the site's home-base cards give
  // them (apps/web's HomeBaseCard.svelte). Tiles report their size and
  // whether they're on screen, which decides the layer they pull (C-5).
  import type { ParticipantView } from "../../shared/protocol.ts";
  import type { CallController } from "../controller.ts";
  import { MicOff } from "@lucide/svelte";
  import SunCircuit from "@horizon-time/web/components/SunCircuit.svelte";
  import { horizonPair } from "@horizon-time/web/lib/horizon-pair.ts";
  import {
    glowGradient,
    glowPercents,
    skyAt,
  } from "@horizon-time/web/lib/sky.ts";
  import paperNoise from "@horizon-time/web/assets/sky/paper-noise.webp";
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

  /** Where the band's words sit on the frame's sky, so its scheme is read
      from the sky behind them, as the home-base card reads its own. */
  const BAND_FOCUS = { x: 0.3, y: 0.95 };

  /** The frame's width round the picture, and the band's height under it. */
  const FRAME = "7px";
  const BAND = "2.25rem";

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

  let tile = $state<HTMLDivElement>();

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
    let width = el.clientWidth;
    let visible = true;
    const report = () =>
      controller.reportTile({ participantId, width, visible });
    const resize = new ResizeObserver(([entry]) => {
      width = entry!.contentRect.width;
      report();
    });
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
      controller.reportTile({ participantId, gone: true });
    };
  });

  /* Their sky and their reading, or none where Cloudflare couldn't place
     them: a frame on the plain paper then, rather than a sky that would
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
  {@render card()}
{:else}
  <!-- A size container filling the space given, so the tile can be sized
       against its width and its height (`cqw`, `cqh`): as wide as the
       space, unless that would make it taller, then as tall. -->
  <div class="[container-type:size] grid min-h-0 min-w-0 place-items-center">
    {@render card()}
  </div>
{/if}

<!-- The frame is the tile's padding and the picture its content box
     (`box-content`), so the camera's shape (`aspect-ratio`) is the
     picture's, whatever the frame and the band add round it. In the strip
     under a shared screen the tile takes the row's height and its camera's
     width for it. `data-tile` is what the browser tests find it by. -->
{#snippet card()}
  <div
    bind:this={tile}
    data-tile
    style:aspect-ratio={aspect}
    style:width={compact
      ? undefined
      : `min(100cqw - 2 * ${FRAME}, ${aspect} * (100cqh - ${FRAME} - ${BAND}))`}
    style:--frame={FRAME}
    style:--band={BAND}
    class={[
      "group relative isolate box-content flex-none overflow-hidden shadow-[0_18px_50px_-18px_rgb(30_20_10/0.45),0_2px_6px_rgb(30_20_10/0.08)] ring-2 transition-shadow",
      compact
        ? "h-[calc(100%-10px)] rounded-2xl p-[5px]"
        : "rounded-[1.4rem] px-(--frame) pt-(--frame) pb-(--band)",
      speaking ? "ring-emerald-400" : "ring-black/5 dark:ring-white/10",
      !sky && "paper",
    ]}
  >
    {#if sky}
      <!-- The sky: its ground and glow, and the sun where the glow is
         centred, which only shows past the picture's edge. -->
      <div
        class="absolute inset-0 -z-10 [background-repeat:repeat,no-repeat] transition-[background-color] duration-700 ease-out"
        style={ground}
      >
        <div
          class="absolute size-[2.6rem] -translate-1/2 rounded-full transition-[left,top] duration-700 ease-out"
          style:left="{sky.glowCentre.x * 100}%"
          style:top="{sky.glowCentre.y * 100}%"
          style={SUN}
        ></div>
      </div>
    {/if}

    <div
      class={[
        "relative size-full overflow-hidden bg-gray-900",
        compact ? "rounded-[0.7rem]" : "rounded-[0.95rem]",
      ]}
    >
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
            <span title="Muted"><MicOff size={12} aria-hidden="true" /></span>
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
          {#if p.reconnecting}<span class="text-white/60">reconnecting…</span
            >{/if}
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
    </div>

    {#if !compact}
      <!-- The band: where the sun is in their day, who they are, where, and
         Horizon Time there now, on their sky. -->
      <div
        class="absolute inset-x-0 bottom-0 flex h-(--band) items-center gap-2 px-[calc(var(--frame)+0.5rem)]"
        style={scheme}
      >
        {#if pair && sky}
          <SunCircuit
            {pair}
            {now}
            ground={sky.color}
            class="size-[1.15rem] shrink-0 text-ink"
          />
        {/if}
        <span
          class="truncate font-mulish text-[0.8rem] font-bold tracking-wide text-ink"
        >
          {p.name}
        </span>
        {#if p.place?.city}
          <span class="truncate text-[0.72rem] font-semibold text-muted">
            {p.place.city}
          </span>
        {/if}
        {#if p.quality && p.quality !== "good"}
          {@const q = QUALITY[p.quality]}
          <!-- The unlit bars in the band's own ink, so they show on a light
             sky and a dark one alike. -->
          <span class="shrink-0" title={q.label} data-quality={p.quality}>
            <svg viewBox="0 0 12 12" class="size-3" aria-hidden="true">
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
            class="shrink-0 font-bitter text-[0.95rem] font-semibold tracking-tight text-ink tabular-nums"
          >
            {pair.reading.display}
            <span class="text-muted">{pair.reading.label}</span>
          </span>
        {/if}
      </div>
    {/if}
  </div>
{/snippet}
