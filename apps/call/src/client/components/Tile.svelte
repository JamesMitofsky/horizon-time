<script lang="ts">
  // One participant's tile. Remote tiles report their size and whether
  // they're on screen, which decides the layer they pull (C-5).
  import type { ParticipantView } from "../../shared/protocol.ts";
  import type { CallController } from "../controller.ts";
  import Video from "./Video.svelte";

  const QUALITY_LABEL = {
    good: "Good connection",
    fair: "Fair connection",
    poor: "Poor connection",
  } as const;

  let {
    controller,
    participant: p,
    track,
    self,
    featured,
    speaking,
    isHost,
  }: {
    controller: CallController;
    participant: ParticipantView;
    track: MediaStreamTrack | null;
    self: boolean;
    featured: boolean;
    speaking: boolean;
    isHost: boolean;
  } = $props();

  let tile = $state<HTMLDivElement>();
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

<div bind:this={tile} class={["tile", { featured, speaking }]}>
  {#if track && p.cameraOn}
    <Video {track} mirror={self} />
  {:else}
    <div class="avatar">{p.name.slice(0, 1).toUpperCase()}</div>
  {/if}
  <div class="label">
    {#if p.handRaised}<span title="Hand raised">✋</span>{/if}
    {#if !p.micOn}<span title="Muted">🔇</span>{/if}
    <span>{p.name}{self ? " (you)" : ""}</span>
    {#if p.quality}
      <span class="quality {p.quality}" title={QUALITY_LABEL[p.quality]}></span>
    {/if}
    {#if p.reconnecting}<span class="muted">reconnecting…</span>{/if}
  </div>
  {#if isHost && !self}
    <div class="host-menu">
      {#if p.micOn}
        <button
          onclick={() =>
            controller.host({ action: "mute", participantId: p.id })}
        >
          Mute
        </button>
      {/if}
      <button
        onclick={() =>
          controller.host({ action: "remove", participantId: p.id })}
      >
        Remove
      </button>
    </div>
  {/if}
</div>
