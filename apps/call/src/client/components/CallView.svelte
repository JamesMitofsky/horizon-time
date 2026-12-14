<script lang="ts">
  import { createSubscriber } from "svelte/reactivity";
  import type { ParticipantView } from "../../shared/protocol.ts";
  import type { CallController, Snapshot } from "../controller.ts";
  import {
    Hand,
    LayoutGrid,
    MessageSquare,
    Mic,
    MicOff,
    PhoneOff,
    Power,
    ScreenShare,
    ScreenShareOff,
    SquareUser,
    Users,
    Video as VideoOn,
    VideoOff,
  } from "@lucide/svelte";
  import ShareButton from "@horizon-time/web/components/ShareButton.svelte";
  import { canShareScreen } from "../media.ts";
  import AudioSink from "./AudioSink.svelte";
  import Tile from "./Tile.svelte";
  import Video from "./Video.svelte";

  type Layout = "grid" | "speaker";
  type Panel = "people" | "chat" | null;

  let { controller, slug }: { controller: CallController; slug: string } =
    $props();

  // The controller's snapshot, read again each time the controller says it
  // changed, for as long as anything on the page reads it.
  const subscribe = $derived(
    createSubscriber((update) => controller.subscribe(update)),
  );
  const s: Snapshot = $derived.by(() => {
    subscribe();
    return controller.getSnapshot();
  });

  let layout = $state<Layout>("grid");
  let panel = $state<Panel>(null);
  let audioBlocked = $state(false);
  let draft = $state("");

  const self = $derived(s.self);
  const isHost = $derived(self?.role === "host");
  const others = $derived(s.participants.filter((p) => p.id !== self?.id));
  const remote = (pid: string, trackName: "camera" | "screen" | "mic") =>
    s.remotes.find((r) => r.participantId === pid && r.trackName === trackName)
      ?.track ?? null;

  const sharer = $derived(
    s.publications.find((p) => p.trackName === "screen")?.participantId ?? null,
  );
  const screenTrack = $derived(
    sharer === self?.id ? s.screen : sharer ? remote(sharer, "screen") : null,
  );
  // Speaker view features the active speaker, else whoever joined first.
  // The roster drops someone who leaves a moment before the speaker does.
  const featured = $derived(
    !sharer && layout === "speaker"
      ? (others.find((p) => p.id === s.speaker) ?? others[0] ?? null)
      : null,
  );
  const featuredId = $derived(featured?.id ?? null);
  const reconnecting = $derived(
    s.signal.kind === "reconnecting" ||
      s.connection === "disconnected" ||
      s.connection === "failed",
  );
  const everyone = $derived(
    self
      ? [...others, s.participants.find((p) => p.id === self.id) ?? self]
      : others,
  );
  const strip = $derived(everyone.filter((p) => p.id !== featuredId));
  const mics = $derived(
    s.remotes.flatMap((r) =>
      r.trackName === "mic" && r.track ? [{ mid: r.mid, track: r.track }] : [],
    ),
  );
  // Not part of the snapshot; read again with each one, as it can change
  // mid-call (F-7).
  const sinkId = $derived.by(() => {
    void s;
    return controller.choice.speaker;
  });

  /* A call's state, said in a chip: the nav's pill (apps/web's
     SiteNav.astro), the ink thinned by alpha so it holds on the paper in
     either scheme. A warning's is amber. */
  const pill =
    "rounded-full bg-ink/[0.08] px-2.5 py-1 text-xs font-semibold text-muted dark:bg-ink/[0.14]";
  const warnPill =
    "rounded-full bg-amber-400/30 px-2.5 py-1 text-xs font-semibold text-amber-900 dark:text-amber-200";
  /* The people and the chat, on paper beside the tiles; over them, and
     nearly the window's height, on a phone. */
  const panelClass =
    "paper flex w-72 flex-none flex-col gap-3 overflow-y-auto rounded-3xl p-4 text-ink max-sm:fixed max-sm:inset-x-2 max-sm:top-16 max-sm:bottom-20 max-sm:z-10 max-sm:w-auto";

  function enableAudio() {
    for (const el of document.querySelectorAll("audio")) void el.play();
    audioBlocked = false;
  }

  function send(e: SubmitEvent) {
    e.preventDefault();
    if (draft.trim()) controller.sendChat(draft);
    draft = "";
  }
</script>

{#snippet tile(p: ParticipantView)}
  <Tile
    {controller}
    participant={p}
    track={p.id === self?.id ? s.camera : remote(p.id, "camera")}
    self={p.id === self?.id}
    featured={p.id === featuredId}
    speaking={p.id === s.speaker}
    {isHost}
  />
{/snippet}

<!-- The call fills the window, its tiles over the sky, its controls on the
     site's paper (`paper`) as the site's nav and music switch are. -->
<div class="flex h-dvh flex-col gap-2 p-2 md:gap-3 md:p-3">
  <header
    class="flex flex-wrap items-center gap-2 rounded-3xl paper px-2 py-1.5"
  >
    <!-- The site's own share button: the system's share sheet where there
         is one, the clipboard elsewhere. -->
    <ShareButton
      url={`${location.origin}/r/${slug}`}
      title="Join the call"
      name="Share the call's link"
      class="button-control"
    />
    {#if s.locked}
      <span class={pill}>Locked</span>
    {/if}
    {#if s.profile !== "standard"}
      <span class={pill}>
        {s.profile === "economy" ? "Economy video" : "Audio-first"}
      </span>
    {/if}
    {#if s.degraded}
      <span class={warnPill}>Weak connection: showing the speaker only</span>
    {/if}
    {#if isHost && s.budgetWarning}
      <span class={warnPill}>Over 80% of this month's video allowance</span>
    {/if}
    <span class="flex-1"></span>
    <button
      class="button-control"
      onclick={() => (layout = layout === "grid" ? "speaker" : "grid")}
    >
      {#if layout === "grid"}<SquareUser size={16} />{:else}<LayoutGrid
          size={16}
        />{/if}
      {layout === "grid" ? "Speaker view" : "Grid view"}
    </button>
    <button
      class="button-control"
      aria-pressed={panel === "people"}
      onclick={() => (panel = panel === "people" ? null : "people")}
    >
      <Users size={16} />
      People ({s.participants.length})
    </button>
    <button
      class="button-control"
      aria-pressed={panel === "chat"}
      onclick={() => (panel = panel === "chat" ? null : "chat")}
    >
      <MessageSquare size={16} />
      Chat
    </button>
  </header>

  {#if reconnecting}
    <div class="mx-auto rounded-full paper px-4 py-1.5 text-sm text-ink">
      Reconnecting…
    </div>
  {/if}
  {#if audioBlocked}
    <button class="mx-auto button-main" onclick={enableAudio}>
      Click to enable audio
    </button>
  {/if}
  {#if s.error}
    <!-- `data-banner` is what the browser tests find it by. -->
    <div
      data-banner="error"
      class="mx-auto rounded-full bg-red-600 px-4 py-1.5 text-sm text-white"
    >
      {s.error}
    </div>
  {/if}

  <div class="flex min-h-0 flex-1 gap-2 md:gap-3">
    {#if screenTrack || featured}
      <div class="flex min-w-0 flex-1 flex-col gap-2 md:gap-3">
        <div class="flex min-h-0 flex-1 *:flex-1">
          {#if screenTrack}
            <div
              class="relative overflow-hidden rounded-2xl bg-black shadow-[0_18px_50px_-18px_rgb(30_20_10/0.45),0_2px_6px_rgb(30_20_10/0.08)]"
            >
              <Video track={screenTrack} contain />
            </div>
          {:else if featured}
            {#key featured.id}{@render tile(featured)}{/key}
          {/if}
        </div>
        <div
          class="flex h-34 flex-none gap-2 overflow-x-auto *:w-52 *:flex-none md:gap-3"
        >
          {#each screenTrack ? everyone : strip as p (p.id)}
            {@render tile(p)}
          {/each}
        </div>
      </div>
    {:else}
      <div
        class="grid flex-1 auto-rows-[minmax(0,1fr)] grid-cols-[repeat(var(--cols),minmax(0,1fr))] gap-2 md:gap-3 max-sm:portrait:auto-rows-[minmax(9rem,1fr)] max-sm:portrait:grid-cols-[repeat(min(var(--cols),2),minmax(0,1fr))] max-sm:portrait:overflow-y-auto"
        style:--cols={Math.ceil(Math.sqrt(everyone.length || 1))}
      >
        {#each everyone as p (p.id)}
          {@render tile(p)}
        {/each}
      </div>
    {/if}

    {#if panel === "people"}
      <aside class={panelClass}>
        <h2 class="font-bitter text-lg font-semibold tracking-tight">People</h2>
        {#if isHost}
          <label class="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              class="accent-gray-900 dark:accent-gray-100"
              checked={s.locked}
              onchange={(e) =>
                controller.host({
                  action: "lock",
                  locked: e.currentTarget.checked,
                })}
            />
            Lock the call
          </label>
        {/if}
        <ul class="flex flex-col gap-2 text-sm">
          {#each s.participants as p (p.id)}
            <li class="flex items-center gap-1.5">
              {#if p.handRaised}<Hand size={14} aria-label="Hand raised" />{/if}
              <span class="truncate">{p.name}</span>
              {#if p.role === "host"}
                <span class="text-xs text-muted">host</span>
              {/if}
              {#if !p.micOn}
                <MicOff size={14} class="text-muted" aria-label="Muted" />
              {/if}
            </li>
          {/each}
        </ul>
      </aside>
    {/if}
    {#if panel === "chat"}
      <aside class={panelClass}>
        <h2 class="font-bitter text-lg font-semibold tracking-tight">Chat</h2>
        <ol class="flex flex-1 flex-col gap-2 overflow-y-auto text-sm">
          {#each s.chat as m (`${m.from}-${m.at}`)}
            <li><span class="font-semibold">{m.name}</span> {m.text}</li>
          {/each}
        </ol>
        <form onsubmit={send}>
          <input
            class="field"
            bind:value={draft}
            maxlength={2000}
            placeholder="Message everyone"
          />
        </form>
      </aside>
    {/if}
  </div>

  <footer
    class="mx-auto flex max-w-full flex-wrap items-center justify-center gap-2 rounded-3xl paper p-1.5"
  >
    <button
      class="button-icon"
      aria-label={s.micOn ? "Mute" : "Unmute"}
      title={s.micOn ? "Mute" : "Unmute"}
      data-off={!s.micOn || undefined}
      onclick={() => void controller.toggleMic().catch(controller.showError)}
    >
      {#if s.micOn}<Mic size={18} />{:else}<MicOff size={18} />{/if}
    </button>
    <button
      class="button-icon"
      aria-label={s.cameraOn ? "Stop camera" : "Start camera"}
      title={s.cameraOn ? "Stop camera" : "Start camera"}
      data-off={!s.cameraOn || undefined}
      onclick={() => void controller.toggleCamera().catch(controller.showError)}
    >
      {#if s.cameraOn}<VideoOn size={18} />{:else}<VideoOff size={18} />{/if}
    </button>
    {#if canShareScreen()}
      {#if s.screen}
        <button
          class="button-icon"
          aria-label="Stop sharing"
          title="Stop sharing"
          onclick={() => void controller.stopScreen()}
        >
          <ScreenShareOff size={18} />
        </button>
      {:else}
        <button
          class="button-icon"
          aria-label="Share screen"
          title="Share screen"
          disabled={!!sharer}
          onclick={() =>
            void controller.shareScreen().catch(controller.showError)}
        >
          <ScreenShare size={18} />
        </button>
      {/if}
    {/if}
    <button
      class="button-icon"
      aria-label={s.handRaised ? "Lower hand" : "Raise hand"}
      title={s.handRaised ? "Lower hand" : "Raise hand"}
      aria-pressed={s.handRaised}
      onclick={() => controller.toggleHand()}
    >
      <Hand size={18} />
    </button>
    {#if isHost}
      <button
        class="button-danger-icon"
        aria-label="End for all"
        title="End for all"
        onclick={() => controller.host({ action: "end" })}
      >
        <Power size={18} />
      </button>
    {/if}
    <button
      class="button-danger-icon"
      aria-label="Leave"
      title="Leave"
      onclick={() => controller.leave()}
    >
      <PhoneOff size={18} />
    </button>
  </footer>

  {#each mics as r (r.mid)}
    <AudioSink
      track={r.track}
      {sinkId}
      onBlocked={() => (audioBlocked = true)}
    />
  {/each}
</div>
