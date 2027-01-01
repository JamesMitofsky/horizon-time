<script lang="ts">
  import { createSubscriber, MediaQuery } from "svelte/reactivity";
  import { onMount } from "svelte";
  import { cubicIn, cubicOut } from "svelte/easing";
  import { prefersReducedMotion } from "svelte/motion";
  import { fade, fly, scale } from "svelte/transition";
  import type { ChatMessage, ParticipantView } from "../../shared/protocol.ts";
  import type { CallController, Snapshot } from "../controller.ts";
  import {
    AudioLines,
    ChevronUp,
    MessageSquare,
    Mic,
    MicOff,
    MonitorUp,
    MonitorX,
    PanelRightClose,
    Video as VideoOn,
    UserRound,
    VideoOff,
  } from "@lucide/svelte";
  import SunCircuit from "@horizon-time/web/components/SunCircuit.svelte";
  import {
    horizonPair,
    type HorizonPair,
  } from "@horizon-time/web/lib/horizon-pair.ts";
  import { mosaicRows } from "../../shared/mosaic.ts";
  import { claimCallStage, STAGE } from "../call-stage.svelte.ts";
  import { keepWhileEqual, samePlaces } from "../stable.ts";
  import { canShareScreen } from "../media.ts";
  import { visibleViewport } from "../visual-viewport.svelte.ts";
  import AudioSink from "./AudioSink.svelte";
  import DoorExit from "./DoorExit.svelte";
  import SharedScreen from "./SharedScreen.svelte";
  import Tile from "./Tile.svelte";
  import Toast from "./Toast.svelte";
  import Video from "./Video.svelte";

  type Menu = "camera" | "mic" | "leave" | null;

  let { controller }: { controller: CallController } = $props();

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

  /* Unread: the chat closed, and its newest message someone else's and
     newer than the newest the chat showed while it was open. Kept by the
     message rather than a count, so a reconnect, which sends the room's
     history again, doesn't mark old messages new. */
  const messageKey = (m: ChatMessage) => `${m.from}-${m.at}`;
  const newest = $derived(s.chat.at(-1));
  let seen = $state<string | null>(null);
  $effect(() => {
    if (chatOpen && newest) seen = messageKey(newest);
  });
  const unread = $derived(
    !chatOpen &&
      !!newest &&
      newest.from !== self?.id &&
      messageKey(newest) !== seen,
  );
  /* Only the others: the reader saw their own picture before joining
     (PreJoin.svelte), and their own sky would be the one on screen that
     isn't someone else's. */
  const others = $derived(s.participants.filter((p) => p.id !== self?.id));
  /* Where everyone is, the reader included for their own reading in the
     corner: all the call's clock reads of the roster. Kept while it stays
     the same (stable.ts), because the snapshot is replaced on every change
     in the call, the active speaker's as often as five times a second, and
     each copy would otherwise read every attendee's sun again and re-aim
     the clock. */
  const places = $derived.by(
    keepWhileEqual(
      () => s.participants.flatMap(({ place }) => (place ? [place] : [])),
      samePlaces,
    ),
  );
  /* The reader's own place, from the same roster entry the others paint
     their panel of the reader from, so the corner reads what they see. */
  const ownPlace = $derived.by(
    keepWhileEqual(() => (self?.place ? [self.place] : []), samePlaces),
  );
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
  // A peek shows the picture for 5 s in all: FADE_MS fading in, then
  // PEEK_MS while the bar along its bottom runs down. Another peek while
  // it shows starts the time over, and the bar with it.
  const FADE_MS = 350;
  /** 0 where the reader asks for less motion, which makes every
      transition below instant. */
  const motion = $derived(prefersReducedMotion.current ? 0 : 1);
  /* What comes and goes over the call (a notice, a menu) drops in and
     fades out; the chat slides in from the right and back out to it. */
  const dropIn = $derived({ y: -8, duration: 250 * motion, easing: cubicOut });
  const fadeOut = $derived({ duration: 150 * motion });
  const PEEK_MS = 5000 - FADE_MS;
  let peeking = $state(false);
  /** Counts peeks, so a peek while the picture shows restarts its bar. */
  let peeks = $state(0);
  let peekTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(peekTimer));

  /* The time a peek has left, as a bar that holds full while the picture
     fades in and then runs out, shrinking into its right end. The picture
     fades away with it from the start, gently at first and quicker toward
     the end, so it's gone as the bar runs out. Both are drawn with the Web
     Animations API rather than a timer, so they stay smooth and in step
     with the timeout without repainting from script; they re-run, and so
     start over, with each peek. */
  function countdown(bar: HTMLElement) {
    void peeks;
    const run = bar.animate(
      [{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }],
      { duration: PEEK_MS, delay: FADE_MS, easing: "linear", fill: "both" },
    );
    return () => run.cancel();
  }
  /** Where the picture's fade stood when a peek restarts it, so a peek
      while it's fading brings it back up from there rather than from 0. */
  let peekOpacity = 0;
  function peekFade(pip: HTMLElement) {
    void peeks;
    const run = pip.animate(
      [
        { opacity: peekOpacity, easing: "ease-out" },
        {
          opacity: 1,
          offset: FADE_MS / (FADE_MS + PEEK_MS),
          easing: "cubic-bezier(0.4, 0, 0.9, 1)",
        },
        { opacity: 0 },
      ],
      { duration: FADE_MS + PEEK_MS, fill: "both" },
    );
    return () => {
      peekOpacity = Number(getComputedStyle(pip).opacity);
      run.cancel();
    };
  }

  function peekSelf() {
    // The camera's own size shapes the picture before the video reports
    // it, so it doesn't change shape as it fades in.
    const { width, height } = s.camera?.getSettings() ?? {};
    if (!peeking) {
      if (width && height) pipAspect = width / height;
      peekOpacity = 0;
    }
    peeking = true;
    peeks++;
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
      ...places.flatMap((place) => {
        const pair = horizonPair(now, place);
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

  /* The reader's own Horizon Time, in the stage's bottom right corner, or
     none where Cloudflare couldn't place them. */
  const ownPair = $derived(ownPlace[0] && horizonPair(now, ownPlace[0]));

  /* No sky behind the call but a neutral stage, so each person's panel of
     sky stands out from it, the reader's own sky not hiding a panel that
     matches it (call-stage.svelte.ts). */
  claimCallStage();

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
    /* The call is the window and nothing past it, so the page doesn't
       scroll: not dragged, not rubber-banding at its ends, and not
       scrolled by a phone's keyboard, which the call follows instead
       (visual-viewport.svelte.ts). Only the panels' grid scrolls, past
       what a phone fits, and its scroll stops at its ends rather than
       passing to the page. */
    const root = document.documentElement;
    const before = {
      overflow: root.style.overflow,
      overscroll: root.style.overscrollBehavior,
    };
    root.style.overflow = "hidden";
    root.style.overscrollBehavior = "none";
    return () => {
      root.style.overflow = before.overflow;
      root.style.overscrollBehavior = before.overscroll;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  });

  /* The stage, shared out in panels, one to each of the others, each
     painted with the sky over them (Tile.svelte): rows of equal height,
     each split evenly between its panels, as many rows as make the
     smallest picture largest (shared/mosaic.ts). So two people split the
     stage in halves, side by side on a wide window and stacked on a phone
     held upright, and four take a quarter each. On a phone held upright,
     two across at most, and no row under 9rem: past that the stage
     scrolls. */
  /* A phone's chat is the whole screen, the call blurred behind it
     (below); a wider window's is a panel beside the stage. */
  const narrow = new MediaQuery("(max-width: 639px)");
  /* Where on the page the reader can see while a keyboard is up, so the
     call stays where it was on the screen and the chat sits above the
     keyboard (visual-viewport.svelte.ts). */
  const visible = visibleViewport();
  /* Behind a phone's open chat, the call is frosted: its stage, chips and
     bar blurred where they are (`frosted`), under the chat's tint. Blurred
     as elements rather than through the chat's `backdrop-filter`, which
     reads only what lies within its own box and fills its edges from
     themselves, leaving a strip down the screen's side sharp. A blurred
     element spreads into the stage round it, whose colour is the gaps'
     and the page's, so the whole screen is frosted alike. */
  const frosted = $derived(chatOpen && narrow.current);
  /* Safari won't draw a fixed page under its own bars: the status bar
     above, and below, its address bar and, with the keyboard up, the bar
     over the keyboard. It shows the page's canvas there, the stage's flat
     charcoal (CallSky.svelte), so the frost would stop at a hard edge
     against it. A phone's chat fades into that charcoal at its top and its
     foot instead, so the frost runs on into Safari's bars. */
  const chatEnds = `linear-gradient(to bottom, ${STAGE}, transparent 4rem, transparent calc(100% - 6rem), ${STAGE})`;
  const frostable =
    "transition-[filter] duration-300 ease-out motion-reduce:transition-none";
  const portraitPhone = new MediaQuery(
    "(max-width: 639px) and (orientation: portrait)",
  );
  const wide = new MediaQuery("(min-width: 48rem)");
  /** The space between panels, as the call's other gaps (`md:gap-3`). */
  const gap = $derived(wide.current ? 12 : 8);
  const MIN_ROW_REM = 9;
  let stageWidth = $state(0);
  let stageHeight = $state(0);
  const rowCounts = $derived(
    mosaicRows(others.length, stageWidth, stageHeight, {
      gap,
      maxColumns: portraitPhone.current ? 2 : Infinity,
      minRowHeight: portraitPhone.current ? MIN_ROW_REM * 16 : 0,
    }),
  );
  /* Drawn as one grid, so a panel moving to another row as people join
     and leave keeps its element, and its video: as many columns as every
     row's count divides, each panel spanning its row's share of them. */
  const gridColumns = $derived(
    rowCounts.reduce((a, b) => (a * b) / gcd(a, b), 1),
  );
  const placement = $derived(
    rowCounts.flatMap((count, row) =>
      Array.from({ length: count }, () => ({
        row: row + 1,
        span: gridColumns / count,
      })),
    ),
  );
  function gcd(a: number, b: number): number {
    return b ? gcd(b, a % b) : a;
  }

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
  />
{/snippet}

{#snippet ownTime(pair: HorizonPair)}
  <span
    class="flex min-w-0 items-center gap-2 font-bitter text-sm font-semibold tracking-tight text-ink/80 tabular-nums"
    data-own-time
    title="Your Horizon Time"
  >
    <SunCircuit
      {pair}
      {now}
      ground={STAGE}
      class="size-[calc(var(--text-sm)*1.25)] shrink-0"
    />
    <span class="truncate">
      {pair.reading.display}
      <span class="text-muted">{pair.reading.label}</span>
    </span>
  </span>
{/snippet}

<!-- The call fills the window, its panels on a neutral stage
     (call-stage.svelte.ts), and its controls too: glass buttons standing
     on the stage with no bar behind them, as the pre-join's rows stand on
     the sky. Fixed to the window and moved down by as far as a phone's
     keyboard pans the page up, so opening the keyboard leaves it where it
     was on the screen, the keyboard covering its foot. -->
<div
  class="fixed inset-x-0 top-0 flex h-dvh flex-col gap-2 p-2 call-type md:gap-3 md:p-3"
  style:translate={visible.current.top ? `0 ${visible.current.top}px` : null}
>
  <!-- What the call needs to say, floating over its top, only while it
       applies. -->
  <div
    class={[
      "pointer-events-none absolute inset-x-0 top-3 z-20 flex flex-wrap justify-center gap-2 px-3 md:top-4",
      frostable,
      frosted && "frosted",
    ]}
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
    <div
      class={["relative flex min-w-0 flex-1", frostable, frosted && "frosted"]}
    >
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
          class="grid min-w-0 flex-1 overflow-y-auto overscroll-contain"
          style:gap="{gap}px"
          style:grid-template-columns="repeat({gridColumns}, minmax(0, 1fr))"
          style:grid-template-rows="repeat({rowCounts.length}, minmax({portraitPhone.current
            ? `${MIN_ROW_REM}rem`
            : '0'}, 1fr))"
          bind:clientWidth={stageWidth}
          bind:clientHeight={stageHeight}
        >
          {#each others as p, i (p.id)}
            <div
              class="flex min-h-0 min-w-0 *:flex-1"
              style:grid-row={placement[i]?.row}
              style:grid-column="span {placement[i]?.span ?? 1}"
            >
              {@render tile(p)}
            </div>
          {/each}
        </div>
      {:else}
        <!-- Alone: nobody's tile to show yet, so a word in the middle of
           the window, standing on the stage by itself. -->
        <div class="grid flex-1 place-items-center">
          <p class="font-bitter text-xl font-semibold tracking-tight text-ink">
            Waiting for others…
          </p>
        </div>
      {/if}
      {#if peeking && self}
        <!-- Sized on its longer side, so a portrait camera is as small as a
           landscape one. Mirrored, as a mirror shows a face. -->
        <div
          {@attach peekFade}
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
          <div
            {@attach countdown}
            data-peek-left
            class="absolute inset-x-0 bottom-0 h-1 origin-right bg-white/80 shadow-[0_0_4px_rgb(0_0_0/0.35)]"
          ></div>
        </div>
      {/if}
    </div>

    {#if frosted}
      <!-- The chat's tint over the frosted call (`frosted` above), so its
           words hold over a day's sky as over the stage. -->
      <div
        class="pointer-events-none fixed inset-0 z-30 chat-sheet"
        transition:fade={{ duration: 220 * motion }}
      ></div>
    {/if}
    {#if chatOpen}
      <!-- On a phone, the whole screen: the call blurred behind it and
           nothing else, so the chat is open or closed and never a card
           half over the panels. Its height is what the keyboard leaves
           (visual-viewport.svelte.ts), so its field stays just above the
           keyboard while the call behind keeps its place. Beside the stage
           on anything wider. -->
      <aside
        class={[
          "flex flex-col gap-3 overflow-y-auto overscroll-contain text-ink",
          narrow.current
            ? "fixed inset-x-0 top-0 z-30 h-dvh px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
            : "w-72 flex-none rounded-3xl paper p-4",
        ]}
        style:height={narrow.current && visible.current.height
          ? `${visible.current.height}px`
          : null}
        style:background-image={narrow.current ? chatEnds : null}
        in:fly={narrow.current
          ? { y: 24, duration: 280 * motion, easing: cubicOut }
          : { x: 16, duration: 280 * motion, easing: cubicOut }}
        out:fly={narrow.current
          ? { y: 24, duration: 180 * motion, easing: cubicIn }
          : { x: 16, duration: 180 * motion, easing: cubicIn }}
      >
        <!-- Closed from its own corner as well as from the bar, sliding
             back out to the right the way it came in. -->
        <div class="flex items-center justify-between gap-2">
          <h2 class="font-bitter text-lg font-semibold tracking-tight">Chat</h2>
          <button
            class="-mr-2 inline-flex size-11 button-press items-center justify-center rounded-xl text-muted hover:bg-white/40 hover:text-ink dark:hover:bg-white/10"
            title="Close chat"
            aria-label="Close chat"
            onclick={() => (chatOpen = false)}
          >
            <PanelRightClose size={24} />
          </button>
        </div>
        <!-- Each message under its sender's name, the name a quieter
             caption on a line of its own, so the two don't read as one
             sentence. -->
        <ol
          class="flex flex-1 flex-col gap-3 overflow-y-auto overscroll-contain text-sm"
        >
          {#each s.chat as m (`${m.from}-${m.at}`)}
            <li class="flex flex-col gap-0.5">
              <span class="text-xs font-semibold text-muted">{m.name}</span>
              <span class="break-words">{m.text}</span>
            </li>
          {/each}
        </ol>
        <!-- Closer to the panel's edge than the messages are, its corners
             the panel's radius less that gap (24 − 8 px), so they curve
             with the panel's. -->
        <form class="-mx-2 -mb-2" onsubmit={send}>
          <input
            class="field rounded-2xl"
            bind:value={draft}
            maxlength={2000}
            enterkeyhint="send"
            placeholder="Message everyone"
          />
        </form>
      </aside>
    {/if}
  </div>

  <!-- Under 48rem the controls leave no room beside them for the reader's
       own Horizon Time, so it takes a line of its own above their right
       end, still on the stage below the panels. -->
  {#if ownPair && !wide.current}
    <div class={["flex justify-end px-1", frostable, frosted && "frosted"]}>
      {@render ownTime(ownPair)}
    </div>
  {/if}

  <!-- The controls, as icons, each named by what a click does (its title,
       which is also its label), centred; at the right, under where the
       chat opens, the chat's own button. The toasts stack over the row's
       right end: just above it at the window's right, whatever height the
       controls wrap to. -->
  <div
    class={[
      "relative grid grid-cols-[1fr_auto_1fr] items-center gap-2",
      frostable,
      frosted && "frosted",
    ]}
  >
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
      class="col-start-2 flex max-w-full flex-wrap items-center justify-center gap-4"
    >
      <!-- The camera, its menu's caret joined to its left. The menu, a bare
         button with no card round it, rises over the pair, flush with its
         left edge, opened by the caret or shown while the pointer is over
         the pair; its padding, rather than the other menus' margin, bridges
         the gap, so the pointer keeps it open on the way up. Hover only shows it where there's a pointer
         that hovers (Tailwind's `hover` needs `(hover: hover)`), so a tap
         on a phone's camera doesn't open it. -->
      <div role="group" class="group/camera relative flex" data-menu>
        <div
          class={[
            "absolute bottom-full left-0 pb-3 transition-[opacity,visibility] duration-150",
            menu === "camera"
              ? "visible opacity-100"
              : "invisible opacity-0 group-hover/camera:visible group-hover/camera:opacity-100",
          ]}
        >
          <button
            class="button-float"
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
      <!-- The mic, drawn as the camera is: its menu's caret joined to its
         left, the menu rising over the pair. Its one item is studio audio
         (studio-audio.ts), a switch that says whether it's on. -->
      <div role="group" class="group/mic relative flex" data-menu>
        <div
          class={[
            "absolute bottom-full left-0 pb-3 transition-[opacity,visibility] duration-150",
            menu === "mic"
              ? "visible opacity-100"
              : "invisible opacity-0 group-hover/mic:visible group-hover/mic:opacity-100",
          ]}
        >
          <button
            class="button-float-switch"
            role="switch"
            aria-checked={s.studio}
            aria-label="Studio audio"
            title={s.studio ? "Turn studio audio off" : "Turn studio audio on"}
            onclick={() => {
              menu = null;
              controller.toggleStudio();
            }}
          >
            <AudioLines size={18} />
            Studio audio
            <!-- The switch: its state in colour and in where the knob is,
                 and in a word beside it. -->
            <span
              class={[
                "ml-1 w-6 text-right text-xs",
                s.studio ? "text-emerald-700 dark:text-emerald-400" : "",
              ]}>{s.studio ? "On" : "Off"}</span
            >
            <span
              class={[
                "relative h-5 w-9 rounded-full transition-colors duration-200",
                s.studio
                  ? "bg-emerald-600 dark:bg-emerald-500"
                  : "bg-ink/15 ring-1 ring-ink/25 ring-inset dark:bg-white/10 dark:ring-white/25",
              ]}
            >
              <span
                class={[
                  "absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-sm transition-transform duration-200",
                  s.studio && "translate-x-4",
                ]}
              ></span>
            </span>
          </button>
        </div>
        <button
          class="button-caret"
          title="Mic options"
          aria-label="Mic options"
          aria-expanded={menu === "mic"}
          onclick={() => (menu = menu === "mic" ? null : "mic")}
        >
          <ChevronUp size={14} />
        </button>
        <button
          class="button-icon-joined"
          data-off={!s.micOn || undefined}
          title={s.micOn ? "Mute" : "Unmute"}
          aria-label={s.micOn ? "Mute" : "Unmute"}
          onclick={() =>
            void controller.toggleMic().catch(controller.showError)}
        >
          {#if s.micOn}<Mic size={18} />{:else}<MicOff size={18} />{/if}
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
            <MonitorX size={18} />
          </button>
        {:else}
          <button
            class="button-icon"
            title={sharer ? "Share your screen instead" : "Share screen"}
            aria-label="Share screen"
            onclick={() =>
              void controller.shareScreen().catch(controller.showError)}
          >
            <MonitorUp size={18} />
          </button>
        {/if}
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
    <!-- The reader's own Horizon Time, on the stage in its bottom right
         corner as each panel's band gives its person's (above the controls
         instead under 48rem), and the chat's button beside it, offered while the chat is closed; the open chat
         closes from its own corner. -->
    <div class="col-start-3 flex min-w-0 items-center justify-end gap-3">
      {#if ownPair && wide.current}{@render ownTime(ownPair)}{/if}
      {#if !chatOpen}
        <button
          class="relative button-icon"
          title={unread ? "Open chat (unread messages)" : "Open chat"}
          aria-label="Open chat"
          data-unread={unread || undefined}
          onclick={() => (chatOpen = true)}
          in:fade={{ duration: 200 * motion }}
        >
          <MessageSquare size={18} />
          {#if unread}
            <!-- The unread dot, ringed in white so it holds over the
                 button's glass on any sky. -->
            <span
              class="absolute -top-1 -right-1 size-3 rounded-full bg-red-500 ring-2 ring-white dark:ring-gray-900"
              transition:scale={{ duration: 200 * motion }}
            ></span>
          {/if}
        </button>
      {/if}
    </div>
  </div>

  {#each mics as r (r.mid)}
    <AudioSink
      track={r.track}
      {sinkId}
      onBlocked={() => (audioBlocked = true)}
    />
  {/each}
</div>
