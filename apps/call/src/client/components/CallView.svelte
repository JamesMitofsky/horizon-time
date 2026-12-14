<script lang="ts">
  import { createSubscriber } from "svelte/reactivity";
  import type { ParticipantView } from "../../shared/protocol.ts";
  import type { CallController, Snapshot } from "../controller.ts";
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
  let copied = $state(false);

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

  function copyLink() {
    void navigator.clipboard.writeText(`${location.origin}/r/${slug}`);
    copied = true;
  }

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

<div class="call">
  <header>
    <button onclick={copyLink}>{copied ? "Link copied" : "Copy link"}</button>
    {#if s.locked}<span class="pill">Locked</span>{/if}
    {#if s.profile !== "standard"}
      <span class="pill">
        {s.profile === "economy" ? "Economy video" : "Audio-first"}
      </span>
    {/if}
    {#if s.degraded}
      <span class="pill warn">Weak connection: showing the speaker only</span>
    {/if}
    {#if isHost && s.budgetWarning}
      <span class="pill warn">Over 80% of this month's video allowance</span>
    {/if}
    <span class="spacer"></span>
    <button onclick={() => (layout = layout === "grid" ? "speaker" : "grid")}>
      {layout === "grid" ? "Speaker view" : "Grid view"}
    </button>
    <button onclick={() => (panel = panel === "people" ? null : "people")}>
      People ({s.participants.length})
    </button>
    <button onclick={() => (panel = panel === "chat" ? null : "chat")}>
      Chat
    </button>
  </header>

  {#if reconnecting}<div class="banner">Reconnecting…</div>{/if}
  {#if audioBlocked}
    <button class="banner action" onclick={enableAudio}>
      Click to enable audio
    </button>
  {/if}
  {#if s.error}<div class="banner warn">{s.error}</div>{/if}

  <div class="body">
    {#if screenTrack || featured}
      <div class="stage">
        <div class="main">
          {#if screenTrack}
            <div class="tile featured">
              <Video track={screenTrack} contain />
            </div>
          {:else if featured}
            {#key featured.id}{@render tile(featured)}{/key}
          {/if}
        </div>
        <div class="strip">
          {#each screenTrack ? everyone : strip as p (p.id)}
            {@render tile(p)}
          {/each}
        </div>
      </div>
    {:else}
      <div
        class="grid"
        style:--cols={Math.ceil(Math.sqrt(everyone.length || 1))}
      >
        {#each everyone as p (p.id)}
          {@render tile(p)}
        {/each}
      </div>
    {/if}

    {#if panel === "people"}
      <aside>
        <h2>People</h2>
        {#if isHost}
          <label class="check">
            <input
              type="checkbox"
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
        <ul class="people">
          {#each s.participants as p (p.id)}
            <li>
              {p.handRaised ? "✋ " : ""}{p.name}{#if p.role === "host"}<span
                  class="muted"
                >
                  host</span
                >{/if}{!p.micOn ? " 🔇" : ""}
            </li>
          {/each}
        </ul>
      </aside>
    {/if}
    {#if panel === "chat"}
      <aside class="chat">
        <h2>Chat</h2>
        <ol>
          {#each s.chat as m (`${m.from}-${m.at}`)}
            <li><b>{m.name}</b> {m.text}</li>
          {/each}
        </ol>
        <form onsubmit={send}>
          <input
            bind:value={draft}
            maxlength={2000}
            placeholder="Message everyone"
          />
        </form>
      </aside>
    {/if}
  </div>

  <footer>
    <button
      class={{ off: !s.micOn }}
      onclick={() => void controller.toggleMic().catch(controller.showError)}
    >
      {s.micOn ? "Mute" : "Unmute"}
    </button>
    <button
      class={{ off: !s.cameraOn }}
      onclick={() => void controller.toggleCamera().catch(controller.showError)}
    >
      {s.cameraOn ? "Stop camera" : "Start camera"}
    </button>
    {#if canShareScreen()}
      {#if s.screen}
        <button onclick={() => void controller.stopScreen()}>
          Stop sharing
        </button>
      {:else}
        <button
          disabled={!!sharer}
          onclick={() =>
            void controller.shareScreen(false).catch(controller.showError)}
        >
          Share screen
        </button>
        <button
          disabled={!!sharer}
          onclick={() =>
            void controller.shareScreen(true).catch(controller.showError)}
        >
          Share video
        </button>
      {/if}
    {/if}
    <button
      class={{ on: s.handRaised }}
      onclick={() => controller.toggleHand()}
    >
      {s.handRaised ? "Lower hand" : "Raise hand"}
    </button>
    <span class="spacer"></span>
    {#if isHost}
      <button class="danger" onclick={() => controller.host({ action: "end" })}>
        End for all
      </button>
    {/if}
    <button class="danger" onclick={() => controller.leave()}>Leave</button>
  </footer>

  {#each mics as r (r.mid)}
    <AudioSink
      track={r.track}
      {sinkId}
      onBlocked={() => (audioBlocked = true)}
    />
  {/each}
</div>
