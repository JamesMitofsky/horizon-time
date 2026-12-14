<script lang="ts">
  import { createSubscriber, MediaQuery } from "svelte/reactivity";
  import { onMount } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { prefersReducedMotion } from "svelte/motion";
  import { fade, fly } from "svelte/transition";
  import type { ParticipantView } from "../../shared/protocol.ts";
  import type { CallController, Snapshot } from "../controller.ts";
  import {
    ChevronUp,
    DoorClosedLocked,
    Hand,
    MessageSquare,
    Mic,
    MicOff,
    ScreenShare,
    ScreenShareOff,
    Video as VideoOn,
    UserRound,
    VideoOff,
  } from "@lucide/svelte";
  import ShareButton from "@horizon-time/web/components/ShareButton.svelte";
  import { horizonPair } from "@horizon-time/web/lib/horizon-pair.ts";
  import { canShareScreen } from "../media.ts";
  import AudioSink from "./AudioSink.svelte";
  import DoorExit from "./DoorExit.svelte";
  import SharedScreen from "./SharedScreen.svelte";
  import Tile from "./Tile.svelte";
  import Toast from "./Toast.svelte";
  import Video from "./Video.svelte";

  type Menu = "camera" | "leave" | null;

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

  let chatOpen = $state(false);
  let menu = $state<Menu>(null);
  let audioBlocked = $state(false);
  let draft = $state("");

  const MINUTE_MS = 60 * 1000;
  const self = $derived(s.self);
  const isHost = $derived(self?.role === "host");
  /* Only the others: the reader saw their own picture before joining
     (PreJoin.svelte), and their own sky would be the one on screen that
     isn't someone else's. */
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
  const reconnecting = $derived(
    s.signal.kind === "reconnecting" ||
      s.connection === "disconnected" ||
      s.connection === "failed",
  );
  // Dismissing "Reconnecting…" hides it until the next time it's needed.
  let reconnectingDismissed = $state(false);
  $effect(() => {
    if (!reconnecting) reconnectingDismissed = false;
  });
  /* The caller's own camera has no tile: it's a small picture over the
     stage's top right, hidden until they peek at it. Its shape follows the
     camera's, so a phone's portrait camera isn't cropped to a landscape
     box; until it plays, a landscape one's. */
  let pipAspect = $state(16 / 9);
  // A peek shows the picture for PEEK_MS once it has faded in; another
  // peek while it shows starts the time over.
  const FADE_MS = 350;
  /** 0 where the reader asks for less motion, which makes every
      transition below instant. */
  const motion = $derived(prefersReducedMotion.current ? 0 : 1);
  /* What comes and goes over the call (a notice, the chat, a menu) drops
     or slides in and fades out. */
  const dropIn = $derived({ y: -8, duration: 250 * motion, easing: cubicOut });
  const fadeOut = $derived({ duration: 150 * motion });
  const PEEK_MS = 9000;
  let peeking = $state(false);
  let peekTimer: ReturnType<typeof setTimeout> | undefined;
  // A pulse is a short peek, shown as a mouse or a pen comes onto the
  // camera, so the picture is found before Peek self is.
  const PULSE_MS = 300;
  let pulsing = $state(false);
  let pulseTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => {
    clearTimeout(peekTimer);
    clearTimeout(pulseTimer);
  });

  function pulseSelf(e: PointerEvent) {
    if (e.pointerType === "touch" || peeking || pulsing || !self) return;
    const { width, height } = s.camera?.getSettings() ?? {};
    if (width && height) pipAspect = width / height;
    pulsing = true;
    pulseTimer = setTimeout(() => (pulsing = false), FADE_MS + PULSE_MS);
  }

  function peekSelf() {
    // The camera's own size shapes the picture before the video reports
    // it, so it doesn't change shape as it fades in.
    const { width, height } = s.camera?.getSettings() ?? {};
    if (!peeking && !pulsing && width && height) pipAspect = width / height;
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

  /* The call's clock, shared by every tile. Repaints when the first of the
     readings on screen next changes, as the home-base page does (apps/web's
     HomeBase.svelte): each ticks on the minute from or to its own crossing,
     so no one clock would do. A minute at most, so the skies keep moving
     with the sun. Re-aimed each time rather than run as an interval, which
     would drift. */
  let now = $state(new Date());
  $effect(() => {
    const next = Math.min(
      ...others.flatMap(({ place }) => {
        const pair = place && horizonPair(now, place);
        return pair
          ? [
              pair.reading.changesAt.getTime(),
              pair.flipside.changesAt.getTime(),
            ]
          : [];
      }),
      now.getTime() + MINUTE_MS,
    );
    const timer = setTimeout(
      () => (now = new Date()),
      Math.max(0, next - Date.now()),
    );
    return () => clearTimeout(timer);
  });

  onMount(() => {
    /* Background timers are throttled, so a tab coming back catches up at
       once. */
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") now = new Date();
    };
    /* A menu closes on a click anywhere else, or Escape. */
    const onPointerDown = (e: PointerEvent) => {
      if (!(e.target as Element).closest("[data-menu]")) menu = null;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") menu = null;
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  });

  /* The grid: as near square as the count allows, two across at most on a
     phone held upright, where it scrolls instead. Every row full but the
     first, which takes what's left over, centred, as the home-base page
     lays out its cards: a grid of twice the columns where each tile spans
     two, so a short row can sit offset by half a tile for each it lacks. */
  const portraitPhone = new MediaQuery(
    "(max-width: 639px) and (orientation: portrait)",
  );
  const columns = $derived(
    Math.min(
      Math.ceil(Math.sqrt(others.length || 1)),
      portraitPhone.current ? 2 : Infinity,
    ),
  );
  const rows = $derived(Math.ceil(others.length / columns));
  const columnStarts = $derived.by(() => {
    const first = others.length - (rows - 1) * columns;
    return Array.from({ length: rows }, (_, row) =>
      row === 0 ? first : columns,
    ).flatMap((length) =>
      Array.from({ length }, (_, place) => columns - length + 2 * place + 1),
    );
  });

  /* A call's state, said in a chip floating over the top of the call: the
     nav's pill (apps/web's SiteNav.astro), on the paper. A warning's is
     amber. */
  const pill =
    "paper rounded-full px-3 py-1 text-xs font-semibold text-muted pointer-events-auto";
  /** How long a notice's toast shows, unless held under the pointer. */
  const ERROR_MS = 8000;
  const INFO_MS = 5000;
  const warnPill =
    "rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900 shadow-sm pointer-events-auto dark:bg-amber-950 dark:text-amber-200";
  /* The bottom bar's menus, on paper above the button that opens them. */
  const menuClass =
    "paper absolute bottom-full mb-3 flex w-max flex-col gap-0.5 rounded-2xl p-1.5 text-sm text-ink";
  const menuItem =
    "flex items-center gap-2 rounded-xl px-3 py-2 text-left font-semibold hover:bg-ink/[0.08]";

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

{#snippet tile(p: ParticipantView, compact = false)}
  <Tile
    {controller}
    participant={p}
    track={remote(p.id, "camera")}
    {now}
    {compact}
    speaking={p.id === s.speaker}
    {isHost}
  />
{/snippet}

<!-- The call fills the window, its tiles over the reader's sky, its controls
     on the site's paper (`paper`) as the site's nav and music switch are. -->
<div class="relative flex h-dvh flex-col gap-2 p-2 md:gap-3 md:p-3">
  <!-- What the call needs to say, floating over its top, only while it
       applies. -->
  <div
    class="pointer-events-none absolute inset-x-0 top-3 z-20 flex flex-wrap justify-center gap-2 px-3 md:top-4"
  >
    {#if s.locked}<span class={pill} in:fly={dropIn} out:fade={fadeOut}
        >Locked</span
      >{/if}
    {#if s.profile !== "standard"}
      <span class={pill} in:fly={dropIn} out:fade={fadeOut}>
        {s.profile === "economy" ? "Economy video" : "Audio-first"}
      </span>
    {/if}
    {#if s.degraded}
      <span class={warnPill} in:fly={dropIn} out:fade={fadeOut}
        >Weak connection: showing the speaker only</span
      >
    {/if}
    {#if isHost && s.budgetWarning}
      <span class={warnPill} in:fly={dropIn} out:fade={fadeOut}
        >Over 80% of this month's video allowance</span
      >
    {/if}
    {#if audioBlocked}
      <button
        class="pointer-events-auto button-main"
        onclick={enableAudio}
        in:fly={dropIn}
        out:fade={fadeOut}
      >
        Click to enable audio
      </button>
    {/if}
  </div>

  <div class="flex min-h-0 flex-1 gap-2 md:gap-3">
    <!-- The stage: what the caller is watching, with their own picture
         over its top right while they peek at it, which stays put while a
         phone's grid scrolls under it. -->
    <div class="relative flex min-w-0 flex-1">
      {#if screenTrack}
        <div class="flex min-w-0 flex-1 flex-col gap-2 md:gap-3">
          <div class="flex min-h-0 flex-1 *:flex-1">
            {#key screenTrack}<SharedScreen track={screenTrack} />{/key}
          </div>
          {#if others.length}
            <div class="flex h-34 flex-none gap-2 overflow-x-auto md:gap-3">
              {#each others as p (p.id)}
                {@render tile(p, true)}
              {/each}
            </div>
          {/if}
        </div>
      {:else if others.length}
        <div
          class={[
            "grid flex-1 gap-2 md:gap-3",
            portraitPhone.current
              ? "auto-rows-[minmax(9rem,1fr)] overflow-y-auto"
              : "grid-rows-[repeat(var(--rows),minmax(0,1fr))]",
          ]}
          style:grid-template-columns="repeat({columns * 2}, minmax(0, 1fr))"
          style:--rows={rows}
        >
          {#each others as p, i (p.id)}
            <div
              class="col-span-2 flex min-h-0 *:flex-1"
              style:grid-column-start={columnStarts[i]}
            >
              {@render tile(p)}
            </div>
          {/each}
        </div>
      {:else}
        <!-- Alone: nobody's tile to show yet, and the one time the link is
           worth handing out from inside the call. -->
        <div class="grid flex-1 place-items-center">
          <div
            class="flex max-w-sm flex-col items-center gap-3 rounded-3xl paper p-6 text-center text-ink"
          >
            <p class="font-bitter text-xl font-semibold tracking-tight">
              Waiting for others
            </p>
            <p class="text-sm text-muted">
              Send them the link to this call to bring them in.
            </p>
            <ShareButton
              url={`${location.origin}/r/${slug}`}
              title="Join the call"
              name="Share the call's link"
              class="button-main"
            />
          </div>
        </div>
      {/if}
      {#if (peeking || pulsing) && self}
        <!-- Sized on its longer side, so a portrait camera is as small as a
           landscape one. Mirrored, as a mirror shows a face. -->
        <div
          transition:fade={{ duration: FADE_MS }}
          class={[
            "absolute top-2 right-2 z-1 overflow-hidden rounded-2xl bg-gray-900 shadow-[0_18px_50px_-18px_rgb(30_20_10/0.45),0_2px_6px_rgb(30_20_10/0.08)] ring-2 ring-black/5 dark:ring-white/10",
            pipAspect >= 1 ? "w-36 sm:w-48 md:w-60" : "h-36 sm:h-48 md:h-60",
          ]}
          style:aspect-ratio={pipAspect}
        >
          {#if s.camera && s.cameraOn}
            <Video
              track={s.camera}
              mirror
              onaspect={(ratio) => (pipAspect = ratio)}
            />
          {:else}
            <div
              class="grid size-full place-items-center text-sm font-semibold text-white/70"
            >
              Camera off
            </div>
          {/if}
        </div>
      {/if}
    </div>

    {#if chatOpen}
      <aside
        class="flex w-72 flex-none flex-col gap-3 overflow-y-auto rounded-3xl paper p-4 text-ink max-sm:fixed max-sm:inset-x-2 max-sm:top-2 max-sm:bottom-20 max-sm:z-10 max-sm:w-auto"
        in:fly={{ x: 16, duration: 280 * motion, easing: cubicOut }}
        out:fade={{ duration: 120 * motion }}
      >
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

  <!-- The controls, as icons, each named by what a click does (its title,
       which is also its label). -->
  <!-- The controls, with the toasts stacked over their right end: just
       above the controls at the window's right, whatever height the
       controls wrap to. -->
  <div class="relative flex">
    <div
      class="pointer-events-none absolute right-0 bottom-full z-20 mb-2 flex flex-col items-end gap-2 md:mb-3"
    >
      {#if reconnecting && !reconnectingDismissed}
        <Toast {motion} ondismiss={() => (reconnectingDismissed = true)}>
          Reconnecting…
        </Toast>
      {/if}
      {#if s.notice}
        {#key s.notice.id}
          {@const { id, tone, message, debug } = s.notice}
          <!-- An error's `data-banner` is what the browser tests find it by. -->
          <Toast
            data-banner={tone === "error" ? "error" : undefined}
            {tone}
            {debug}
            timeout={tone === "error" ? ERROR_MS : INFO_MS}
            {motion}
            ondismiss={() => controller.dismissNotice(id)}
          >
            {message}
          </Toast>
        {/key}
      {/if}
    </div>
    <footer
      class="mx-auto flex max-w-full flex-wrap items-center justify-center gap-4 rounded-3xl paper px-2.5 py-1.5"
    >
      <button
        class="button-icon"
        data-off={!s.micOn || undefined}
        title={s.micOn ? "Mute" : "Unmute"}
        aria-label={s.micOn ? "Mute" : "Unmute"}
        onclick={() => void controller.toggleMic().catch(controller.showError)}
      >
        {#if s.micOn}<Mic size={18} />{:else}<MicOff size={18} />{/if}
      </button>
      <!-- The camera, its menu's caret joined to its left. The menu rises
         over the pair, flush with its left edge, opened by the caret or
         shown while the pointer is over the pair; its padding, rather than
         the other menus' margin, bridges the gap, so the pointer keeps it
         open on the way up. Hover only shows it where there's a pointer
         that hovers (Tailwind's `hover` needs `(hover: hover)`), so a tap
         on a phone's camera doesn't open it. -->
      <div
        role="group"
        class="group/camera relative flex"
        data-menu
        onpointerenter={pulseSelf}
      >
        <div
          class={[
            "absolute bottom-full left-0 pb-3 transition-[opacity,visibility] duration-150",
            menu === "camera"
              ? "visible opacity-100"
              : "invisible opacity-0 group-hover/camera:visible group-hover/camera:opacity-100",
          ]}
        >
          <div class="flex rounded-2xl paper p-1.5">
            <button
              class="button-icon"
              aria-pressed={peeking}
              title="Peek self"
              aria-label="Peek self"
              onclick={() => {
                menu = null;
                peekSelf();
              }}
            >
              <UserRound size={18} />
            </button>
          </div>
        </div>
        <button
          class="button-caret"
          title="Camera options"
          aria-label="Camera options"
          aria-expanded={menu === "camera"}
          onclick={() => (menu = menu === "camera" ? null : "camera")}
        >
          <ChevronUp size={14} />
        </button>
        <button
          class="button-icon-joined"
          data-off={!s.cameraOn || undefined}
          title={s.cameraOn ? "Stop camera" : "Start camera"}
          aria-label={s.cameraOn ? "Stop camera" : "Start camera"}
          onclick={() =>
            void controller.toggleCamera().catch(controller.showError)}
        >
          {#if s.cameraOn}<VideoOn size={18} />{:else}<VideoOff
              size={18}
            />{/if}
        </button>
      </div>
      {#if canShareScreen()}
        {#if s.screen}
          <button
            class="button-icon"
            aria-pressed="true"
            title="Stop sharing"
            aria-label="Stop sharing"
            onclick={() => void controller.stopScreen()}
          >
            <ScreenShareOff size={18} />
          </button>
        {:else}
          <button
            class="button-icon"
            title={sharer ? "Share your screen instead" : "Share screen"}
            aria-label="Share screen"
            onclick={() =>
              void controller.shareScreen().catch(controller.showError)}
          >
            <ScreenShare size={18} />
          </button>
        {/if}
      {/if}
      <button
        class="button-icon"
        aria-pressed={s.handRaised}
        title={s.handRaised ? "Lower hand" : "Raise hand"}
        aria-label={s.handRaised ? "Lower hand" : "Raise hand"}
        onclick={() => controller.toggleHand()}
      >
        <Hand size={18} />
      </button>
      <button
        class="button-icon"
        aria-pressed={chatOpen}
        title="Chat"
        aria-label="Chat"
        onclick={() => (chatOpen = !chatOpen)}
      >
        <MessageSquare size={18} />
      </button>
      {#if isHost}
        <button
          class="button-icon"
          aria-pressed={s.locked}
          title={s.locked ? "Unlock the call" : "Lock the call"}
          aria-label={s.locked ? "Unlock the call" : "Lock the call"}
          onclick={() => controller.host({ action: "lock", locked: !s.locked })}
        >
          <DoorClosedLocked size={18} />
        </button>
      {/if}
      <span class="h-6 w-px bg-current opacity-15"></span>
      <!-- Leaving, quiet until pointed at. The host may also end the call for
         everyone, which can't be taken back, so they're asked which. -->
      <div class="relative" data-menu>
        <button
          class="button-leave"
          title="Leave"
          aria-label="Leave"
          aria-expanded={isHost ? menu === "leave" : undefined}
          onclick={() =>
            isHost
              ? (menu = menu === "leave" ? null : "leave")
              : controller.leave()}
        >
          <DoorExit size={18} />
        </button>
        {#if menu === "leave"}
          <div
            class={[menuClass, "right-0"]}
            in:fly={{ y: 6, duration: 200 * motion, easing: cubicOut }}
            out:fade={{ duration: 120 * motion }}
          >
            <button class={menuItem} onclick={() => controller.leave()}>
              Leave the call
            </button>
            <button
              class={[menuItem, "text-red-600 dark:text-red-400"]}
              onclick={() => controller.host({ action: "end" })}
            >
              End the call for everyone
            </button>
          </div>
        {/if}
      </div>
    </footer>
  </div>

  {#each mics as r (r.mid)}
    <AudioSink
      track={r.track}
      {sinkId}
      onBlocked={() => (audioBlocked = true)}
    />
  {/each}
</div>
