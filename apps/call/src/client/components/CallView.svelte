<script lang="ts">
  import { createSubscriber } from "svelte/reactivity";
  import { fade } from "svelte/transition";
  import type { ParticipantView } from "../../shared/protocol.ts";
  import type { CallController, Snapshot } from "../controller.ts";
  import {
    ChevronUp,
    Eye,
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
  import SharedScreen from "./SharedScreen.svelte";
  import Tile from "./Tile.svelte";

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
  // The caller's own camera isn't a tile among the others but a small
  // picture-in-picture over the stage's top right, hidden until they peek
  // at it; alone, it's the only tile.
  const me = $derived(
    self ? (s.participants.find((p) => p.id === self.id) ?? self) : null,
  );
  const alone = $derived(others.length === 0);
  const pip = $derived(alone ? null : me);
  const tiles = $derived(alone && me ? [me] : others);
  const strip = $derived(tiles.filter((p) => p.id !== featuredId));
  // The picture's shape follows the camera's, so a phone's portrait camera
  // isn't cropped to a landscape box; until it plays, a landscape one's.
  let pipAspect = $state(16 / 9);
  // The featured tile's shape follows its camera's too, as large as the
  // stage allows, so it's neither cropped to the stage's shape nor padded
  // out to it. Each new speaker starts from a landscape camera's shape, which
  // a speaker whose camera is off keeps.
  let featuredCamera = $state<{ id: string; aspect: number } | null>(null);
  const featuredAspect = $derived(
    featuredCamera?.id === featuredId ? featuredCamera.aspect : 16 / 9,
  );

  // A peek shows the picture for PEEK_MS once it has faded in; another
  // peek while it shows starts the time over.
  const FADE_MS = 350;
  const PEEK_MS = 9000;
  let peeking = $state(false);
  let peekTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(peekTimer));

  // The camera's menu, opened by its caret or shown while the pointer is
  // over the camera; a click outside it or Escape closes it.
  let cameraMenu = $state(false);
  let cameraGroup = $state<HTMLDivElement>();
  $effect(() => {
    if (!cameraMenu) return;
    const outside = (e: PointerEvent) => {
      if (!cameraGroup?.contains(e.target as Node)) cameraMenu = false;
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") cameraMenu = false;
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  });

  function peekSelf() {
    // The camera's own size shapes the picture before the video reports
    // it, so it doesn't change shape as it fades in.
    const { width, height } = s.camera?.getSettings() ?? {};
    if (!peeking && width && height) pipAspect = width / height;
    peeking = true;
    clearTimeout(peekTimer);
    peekTimer = setTimeout(() => (peeking = false), FADE_MS + PEEK_MS);
  }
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

{#snippet tile(p: ParticipantView, onaspect?: (ratio: number) => void)}
  <Tile
    {controller}
    participant={p}
    track={p.id === self?.id ? s.camera : remote(p.id, "camera")}
    self={p.id === self?.id}
    featured={p.id === featuredId}
    speaking={p.id === s.speaker}
    {isHost}
    {onaspect}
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
    <!-- The stage: what the caller is watching, with their own picture
         over its top right, which stays put while a phone's grid scrolls
         under it. -->
    <div class="relative flex min-w-0 flex-1">
      {#if screenTrack || featured}
        <div class="flex min-w-0 flex-1 flex-col gap-2 md:gap-3">
          <div class="flex min-h-0 flex-1 *:flex-1">
            {#if screenTrack}
              {#key screenTrack}<SharedScreen track={screenTrack} />{/key}
            {:else if featured}
              <!-- A size container, as the shared screen's stage is, so the
                   tile can be sized against its width and its height. -->
              <div class="[container-type:size] grid place-items-center">
                <div
                  class="grid"
                  style:aspect-ratio={featuredAspect}
                  style:width={`min(100cqw, ${featuredAspect} * 100cqh)`}
                >
                  {#key featured.id}
                    {@render tile(featured, (aspect) => {
                      featuredCamera = { id: featured.id, aspect };
                    })}
                  {/key}
                </div>
              </div>
            {/if}
          </div>
          {#if strip.length}
            <div
              class="flex h-34 flex-none gap-2 overflow-x-auto *:w-52 *:flex-none md:gap-3"
            >
              {#each strip as p (p.id)}
                {@render tile(p)}
              {/each}
            </div>
          {/if}
        </div>
      {:else}
        <div
          class="grid flex-1 auto-rows-[minmax(0,1fr)] grid-cols-[repeat(var(--cols),minmax(0,1fr))] gap-2 md:gap-3 max-sm:portrait:auto-rows-[minmax(9rem,1fr)] max-sm:portrait:grid-cols-[repeat(min(var(--cols),2),minmax(0,1fr))] max-sm:portrait:overflow-y-auto"
          style:--cols={Math.ceil(Math.sqrt(tiles.length || 1))}
        >
          {#each tiles as p (p.id)}
            {@render tile(p)}
          {/each}
        </div>
      {/if}
      {#if pip && peeking}
        <!-- Sized on its longer side, so a portrait camera is as small as a
           landscape one. -->
        <div
          transition:fade={{ duration: FADE_MS }}
          class={[
            "absolute top-2 right-2 z-1 grid",
            pipAspect >= 1 ? "w-36 sm:w-48 md:w-60" : "h-36 sm:h-48 md:h-60",
          ]}
          style:aspect-ratio={pipAspect}
        >
          {@render tile(pip, (ratio) => (pipAspect = ratio))}
        </div>
      {/if}
    </div>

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
    <!-- The camera, its menu's caret joined to its left. The menu rises
         over the camera; its padding bridges the gap, so the pointer
         keeps it open on the way up. Hover only shows it where there's a
         pointer that hovers (Tailwind's `hover` needs `(hover: hover)`), so
         a tap on a phone's camera doesn't open it. -->
    <div bind:this={cameraGroup} class="group/camera relative flex">
      <div
        class={[
          "absolute right-5 bottom-full translate-x-1/2 pb-2 transition-[opacity,visibility] duration-150",
          cameraMenu
            ? "visible opacity-100"
            : "invisible opacity-0 group-hover/camera:visible group-hover/camera:opacity-100",
        ]}
      >
        <!-- Paper, not glass: the bar's own blur stops a blur inside it
             from reaching the call behind. -->
        <div class="flex rounded-2xl paper p-1.5">
          <button
            class="button-icon"
            aria-label="Peek self"
            title="Peek self"
            aria-pressed={peeking && !!pip}
            disabled={!pip}
            onclick={() => {
              cameraMenu = false;
              peekSelf();
            }}
          >
            <Eye size={18} />
          </button>
        </div>
      </div>
      <button
        class="button-caret"
        aria-label="Camera options"
        title="Camera options"
        aria-expanded={cameraMenu}
        onclick={() => (cameraMenu = !cameraMenu)}
      >
        <ChevronUp size={14} />
      </button>
      <button
        class="button-icon-joined"
        aria-label={s.cameraOn ? "Stop camera" : "Start camera"}
        title={s.cameraOn ? "Stop camera" : "Start camera"}
        data-off={!s.cameraOn || undefined}
        onclick={() =>
          void controller.toggleCamera().catch(controller.showError)}
      >
        {#if s.cameraOn}<VideoOn size={18} />{:else}<VideoOff size={18} />{/if}
      </button>
    </div>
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
