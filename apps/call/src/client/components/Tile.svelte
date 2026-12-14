<script lang="ts">
  // One participant's tile. Remote tiles report their size and whether
  // they're on screen, which decides the layer they pull (C-5).
  import type { ParticipantView } from "../../shared/protocol.ts";
  import type { CallController } from "../controller.ts";
  import { Hand, MicOff } from "@lucide/svelte";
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

  let {
    controller,
    participant: p,
    track,
    self,
    featured,
    speaking,
    isHost,
    row = false,
    onaspect,
  }: {
    controller: CallController;
    participant: ParticipantView;
    track: MediaStreamTrack | null;
    self: boolean;
    featured: boolean;
    speaking: boolean;
    isHost: boolean;
    /** In a row of tiles: the tile takes the row's height and its camera's
        width for it. Otherwise it fits inside the space it's given. */
    row?: boolean;
    /** Told the camera's width over its height whenever it changes. */
    onaspect?: (ratio: number) => void;
  } = $props();

  let tile = $state<HTMLDivElement>();

  // The tile takes its camera's shape, so the picture is neither cropped to
  // the space the tile is given nor padded out to it: where the shapes
  // differ, the sky shows beside it. Until the first frame, the shape the
  // camera says it sends, where it says (a local one does); else a
  // landscape camera's. A camera turned off keeps the last shape seen.
  let measured = $state(0);
  const aspect = $derived.by(() => {
    if (measured) return measured;
    const { width, height } = track?.getSettings() ?? {};
    return width && height ? width / height : 16 / 9;
  });
  // Every snapshot brings a new participant object; the observers only
  // start over when the participant itself changes.
  const id = $derived(p.id);

  $effect(() => {
    const el = tile;
    const participantId = id;
    const isFeatured = featured;
    if (!el || self) return;
    let width = el.clientWidth;
    let visible = true;
    const report = () =>
      controller.reportTile({
        participantId,
        width,
        visible,
        featured: isFeatured,
      });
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
</script>

{#if row}
  {@render card()}
{:else}
  <!-- A size container filling the space given, so the card can be sized
       against its width and its height (`cqw`, `cqh`): as wide as the
       space, unless that would make it taller, then as tall. -->
  <div class="[container-type:size] grid min-h-0 min-w-0 place-items-center">
    {@render card()}
  </div>
{/if}

<!-- A camera's picture, raised off the sky as the site raises a card over
     it (apps/web's HomeBaseCard.svelte), ringed in green while its person
     speaks. `data-tile` is what the browser tests find it by. -->
{#snippet card()}
  <div
    bind:this={tile}
    data-tile
    style:aspect-ratio={aspect}
    style:width={row ? undefined : `min(100cqw, ${aspect} * 100cqh)`}
    class={[
      "group relative overflow-hidden rounded-2xl bg-gray-900 shadow-[0_18px_50px_-18px_rgb(30_20_10/0.45),0_2px_6px_rgb(30_20_10/0.08)] ring-2 transition-shadow",
      row && "h-full flex-none",
      speaking ? "ring-emerald-400" : "ring-transparent",
    ]}
  >
    {#if track && p.cameraOn}
      <Video
        {track}
        mirror={self}
        onaspect={(a) => {
          measured = a;
          onaspect?.(a);
        }}
      />
    {:else}
      <div class="absolute inset-0 grid place-items-center">
        <span
          class="grid size-16 place-items-center rounded-full bg-white/10 font-bitter text-3xl font-semibold text-white/80"
        >
          {p.name.slice(0, 1).toUpperCase()}
        </span>
      </div>
    {/if}
    <div
      class="absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-md"
    >
      {#if p.handRaised}
        <span title="Hand raised"><Hand size={12} aria-hidden="true" /></span>
      {/if}
      {#if !p.micOn}
        <span title="Muted"><MicOff size={12} aria-hidden="true" /></span>
      {/if}
      <span class="truncate">{p.name}{self ? " (you)" : ""}</span>
      {#if p.quality && p.quality !== "good"}
        {@const q = QUALITY[p.quality]}
        <span class="shrink-0" title={q.label} data-quality={p.quality}>
          <svg viewBox="0 0 12 12" class="size-3" aria-hidden="true">
            {#each BAR_HEIGHTS as h, i (i)}
              <rect
                x={i * 4.5}
                y={12 - h}
                width="3"
                height={h}
                rx="0.75"
                class={i < q.bars ? q.colour : "fill-white/30"}
              />
            {/each}
          </svg>
        </span>
      {/if}
      {#if p.reconnecting}<span class="text-white/60">reconnecting…</span>{/if}
    </div>
    <!-- Top left, since the caller's own picture covers the stage's top
       right, and with it the top right tile's corner. -->
    {#if isHost && !self}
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
        <button
          class="rounded-full bg-black/60 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-md transition-colors hover:bg-black/80"
          onclick={() =>
            controller.host({ action: "remove", participantId: p.id })}
        >
          Remove
        </button>
      </div>
    {/if}
  </div>
{/snippet}
