<script lang="ts">
  import { onMount, tick } from "svelte";
  import { fade } from "svelte/transition";
  import { backOut, cubicOut, expoOut } from "svelte/easing";
  import { prefersReducedMotion } from "svelte/motion";
  import { X } from "@lucide/svelte";

  type Result = { url: string; title: string; excerpt: string; label: string };

  let dialogEl: HTMLDialogElement | undefined = $state();
  // The only open/closed flag there is. Svelte keeps the contents mounted for
  // the length of the outro, so nothing has to be held open by hand and there
  // is no second "is it closing?" state to keep in step with this one.
  let isOpen = $state(false);
  // The triggers live in Header.astro, outside this island, so the dialog's own
  // focus restoration can't reach them — track and restore by hand.
  let trigger: HTMLElement | null = null;
  let query = $state("");
  let results = $state<Result[]>([]);
  let loading = $state(false);
  let focused = $state(-1);
  // Set 250ms into a search that is still running. Below that the shell stays a
  // bare pill, so a search that resolves quickly opens straight onto its results
  // instead of flashing "Searching…" for a frame.
  let slowSearch = $state(false);
  // True once any run has finished for the current query, and deliberately NOT
  // cleared by the next keystroke — only by emptying the field. Keystrokes
  // during a settled search must not reopen the "is there a panel?" question,
  // or the panel closes and reopens between every character.
  let hasSettled = $state(false);

  // Whether anything hangs below the input.
  let expanded = $derived(hasSettled || slowSearch);

  let inputEl: HTMLInputElement | undefined = $state();
  let currentSearchId = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let pagefindPromise: Promise<any> | null = null;

  const LABELS: Record<string, string> = {
    posts: "Oaks",
    stuff: "Garden",
    drafts: "Acorns",
  };

  async function ensurePagefind() {
    // Cache the in-flight promise, not the module: concurrent callers (idle
    // preload + first keystroke) share one init, and a failed init is never
    // cached as a usable-but-uninitialised module.
    pagefindPromise ??= (async () => {
      // Built to /pagefind/pagefind.js during `astro build` (absent in dev).
      // Non-literal specifier so the bundler leaves it as a runtime import.
      const path = ["", "pagefind", "pagefind.js"].join("/");
      const mod = await import(/* @vite-ignore */ path);
      await mod.options?.({ excerptLength: 15 });
      if (typeof mod.init === "function") {
        await mod.init();
      }
      return mod;
    })().catch(() => {
      pagefindPromise = null; // let a later search retry
      return null;
    });
    return pagefindPromise;
  }

  function firstSegment(url: string): string {
    return url.replace(/^\//, "").split("/")[0];
  }

  async function runSearch(q: string) {
    currentSearchId++;
    const searchId = currentSearchId;
    // `finally` owns clearing `loading`, so a rejected import/search/data fetch
    // can never strand the dialog on "Searching…".
    try {
      const pf = await ensurePagefind();
      if (!pf) {
        if (searchId === currentSearchId) results = [];
        return;
      }
      const search = await pf.search(q);
      if (searchId !== currentSearchId) return;

      const hits: {
        data: () => Promise<{
          url: string;
          meta?: { title?: string };
          excerpt: string;
        }>;
      }[] = search?.results ?? [];
      const data = await Promise.all(hits.slice(0, 12).map((r) => r.data()));
      if (searchId !== currentSearchId) return;

      results = data
        .map((d) => {
          const seg = firstSegment(d.url);
          return {
            url: d.url,
            title: d.meta?.title ?? d.url,
            excerpt: d.excerpt,
            label: LABELS[seg] ?? "",
          };
        })
        // Only content pages (skip lists/unlisted/categories, though they aren't indexed anymore)
        .filter((r) => r.label !== "");
    } catch {
      // Index chunk fetch failed (offline, stale hashed asset after a deploy).
      if (searchId === currentSearchId) results = [];
    } finally {
      // Only the newest search owns these; stale ones must not clear them.
      if (searchId === currentSearchId) {
        loading = false;
        hasSettled = true;
      }
    }
  }

  // The whole of the dialog's motion, in one place. It used to be described
  // twice — a duration in global.css and a matching timeout here — and the two
  // could disagree without anything noticing. They did: a zero-length CSS
  // transition never starts, so it fires no `transitionend`, so the JS half fell
  // through to a 240ms backstop and held the dialog open (and therefore modal,
  // and the page behind it inert) long after it had visually gone.
  // Long enough for backOut's overshoot to actually read as a spring rather
  // than a blip — the pop needs a few frames on each side of the peak.
  const ENTER_MS = 240;
  // Shorter than the entry, and no overshoot on the way out: a spring closing
  // reads as the panel hesitating, not as it leaving.
  const EXIT_MS = 200;
  // Svelte transitions run on their stated duration regardless of the OS
  // setting, so honour it here. Zero is safe now in a way it was not before:
  // Svelte still fires `outroend`, so the close still lands.
  const enterMs = $derived(prefersReducedMotion.current ? 0 : ENTER_MS);
  const exitMs = $derived(prefersReducedMotion.current ? 0 : EXIT_MS);

  // Fade plus scale. As a transition function it describes entry and exit at
  // once — `u` is the reverse of `t`, so both directions read off one line and
  // cannot drift. `backOut` on the way in overshoots past 1 before settling
  // (t briefly exceeds 1, so u goes briefly negative, so the scale term below
  // briefly exceeds 1 too) — that overshoot is the whole of the "sprung into
  // existence" feel; `cubicOut` on the way out never overshoots, so the close
  // is a plain shrink. Opacity is clamped because CSS opacity does not error
  // on out-of-range values but some engines paint them literally instead of
  // clamping, and an overshot t would otherwise flash a value past full.
  function lift(
    _node: Element,
    { duration, easing }: { duration: number; easing: (t: number) => number },
  ) {
    return {
      duration,
      easing,
      css: (t: number, u: number) =>
        `opacity: ${Math.min(1, Math.max(0, t))}; transform: scale(${1 - 0.35 * u})`,
    };
  }

  async function openDialog() {
    // Consume the pending-request flag Header.astro may have left on <html>.
    // Cleared here rather than at the call sites so it cannot outlive the open
    // it asked for: a flag left standing would reopen the dialog by itself the
    // next time this island mounts after a ClientRouter navigation.
    delete document.documentElement.dataset.searchRequested;

    // Reset here rather than on close: the dialog is still fading out when it
    // closes, and clearing then would blank the panel mid-animation.
    query = "";
    results = [];
    focused = -1;
    hasSettled = false;
    slowSearch = false;

    trigger = document.activeElement as HTMLElement | null;
    // showModal() before the contents mount, not after: a closed <dialog> is
    // `display: none`, and an intro that starts inside one spends its duration
    // unseen and arrives already finished.
    if (dialogEl && !dialogEl.open) dialogEl.showModal();
    isOpen = true;
    // Start the Pagefind fetch as the dialog paints rather than on the first
    // keystroke — it overlaps with the user reaching for the keyboard. Safe to
    // call unconditionally: ensurePagefind() dedupes on the cached promise.
    ensurePagefind();
    // The input is inside the {#if}, so it exists only after this.
    await tick();
    inputEl?.focus();
  }

  // Closing is one flag. Svelte plays the outro, keeps the contents mounted
  // while it runs, and calls finishClose() through `onoutroend` — so the dialog
  // cannot close before the exit is drawn, and cannot stay open after it.
  //
  // The dialog has to stay open for the exit because keeping a *closed* one
  // painted needs the `overlay` property, which is still Chromium-only —
  // everywhere else close() drops the element out of the top layer on the spot.
  function closeDialog() {
    isOpen = false;
  }

  // Also the moment the page behind stops being inert, so it is what the close
  // is really judged on: until this runs, clicks and taps on the page go
  // nowhere no matter how faded the dialog looks.
  function finishClose() {
    // A reopen mid-exit re-mounts the contents and abandons the old outro; this
    // is that outro finishing late, and closing now would shut the dialog that
    // just opened.
    if (isOpen) return;
    dialogEl?.close();
  }

  // Esc closes natively and would skip the fade, so take it over.
  function onCancel(event: Event) {
    event.preventDefault();
    closeDialog();
  }

  // Fires for our own close() and for anything that closes the dialog behind
  // our back. Focus is restored here rather than at the start of the exit
  // because the page is inert until this point, and focusing into an inert
  // subtree silently does nothing.
  function onClose() {
    isOpen = false;
    trigger?.focus();
    trigger = null;
  }

  // showModal() blocks interaction with the page but not wheel scrolling, so
  // the article behind would still drift under the dialog. Keyed on `isOpen`,
  // which flips at the *start* of the exit — so the page is scrollable again as
  // soon as you dismiss, rather than one animation later.
  $effect(() => {
    if (!isOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  });

  $effect(() => {
    // React to query changes immediately (no debounce).
    const q = query;
    focused = -1;
    if (q.trim().length < 2) {
      results = [];
      loading = false;
      hasSettled = false;
      return;
    }
    loading = true;
    runSearch(q.trim());
  });

  $effect(() => {
    // Arms on the first keystroke of a run and disarms when it settles, so a
    // burst of typing measures 250ms once rather than restarting per character.
    if (!loading) {
      slowSearch = false;
      return;
    }
    const timer = setTimeout(() => (slowSearch = true), 250);
    return () => clearTimeout(timer);
  });

  function go(url: string) {
    closeDialog();
    window.location.href = url;
  }

  function onKeydown(e: KeyboardEvent) {
    if (results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      focused = Math.min(focused + 1, results.length - 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      focused = Math.max(focused - 1, -1);
      if (focused === -1) inputEl?.focus();
    } else if (e.key === "Enter" && focused >= 0) {
      e.preventDefault();
      go(results[focused].url);
    }
  }

  onMount(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        isOpen ? closeDialog() : openDialog();
      }
    };
    const onOpenEvent = () => openDialog();
    const onPreloadEvent = () => {
      ensurePagefind();
    };

    document.addEventListener("keydown", onGlobalKey);
    window.addEventListener("open-search", onOpenEvent);
    window.addEventListener("preload-search", onPreloadEvent, { once: true });

    // Claim a press that landed before this island existed. Header.astro leaves
    // the flag on <html>, which ClientRouter preserves across navigations, so
    // the request outlives both hydration and a page swap. openDialog() clears
    // it, so it can only ever be honoured once.
    if (document.documentElement.dataset.searchRequested !== undefined) {
      openDialog();
    }

    // Deliberately no unconditional preload here. requestIdleCallback fires
    // almost immediately on a static page, which dragged pagefind.js and its
    // index chunks into the initial load's critical request chain for every
    // visitor, including the ones who never search. The "preload-search" event
    // (hover/focus on a search trigger) and the first keystroke both warm it,
    // and the fetch is fast enough that neither path feels cold.

    return () => {
      document.removeEventListener("keydown", onGlobalKey);
      window.removeEventListener("open-search", onOpenEvent);
      window.removeEventListener("preload-search", onPreloadEvent);
    };
  });
</script>

<!-- Native <dialog> opened with showModal(): the focus trap, the inert page
     behind it, Esc-to-close and the top layer all come from the platform. The
     dialog itself is a transparent full-viewport shell; the two things that
     actually animate are ordinary elements inside it, so Svelte can own their
     motion and their lifetime together. -->
<dialog
  bind:this={dialogEl}
  class="search-dialog font-bitter"
  aria-label="Explore"
  oncancel={onCancel}
  onclose={onClose}
  onkeydown={onKeydown}
>
  {#if isOpen}
    <!-- A real element rather than `::backdrop`: a pseudo-element cannot be
         driven by a Svelte transition, and dismissal is a plain click on it
         instead of the "was the target the dialog itself?" test the pseudo
         forced. Esc covers the same ground for the keyboard. -->
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="search-backdrop"
      onclick={closeDialog}
      in:fade={{ duration: enterMs, easing: expoOut }}
      out:fade={{ duration: exitMs, easing: cubicOut }}
    ></div>
    <!-- `onoutroend` is the only thing that closes the dialog, which is what
         binds the animation and the modality to a single clock. -->
    <div
      class="search-panel"
      in:lift={{ duration: enterMs, easing: backOut }}
      out:lift={{ duration: exitMs, easing: cubicOut }}
      onoutroend={finishClose}
    >
      <div
        class="search-shell overflow-hidden bg-white shadow-2xl ring-1 ring-black/10 dark:bg-gray-900 dark:ring-white/10"
      >
        <div
          class="search-row flex items-center gap-3 px-6 {expanded
            ? 'border-b border-gray-200 dark:border-gray-700'
            : ''}"
        >
          <!-- The same binoculars the header trigger draws, inlined rather than
               pulled through astro-icon: this is a Svelte island, so it has no
               access to that integration's build-time resolver. The viewBox is
               the header's trim of the artwork's own ink; 16px tall follows the
               480:384 aspect out to 20 wide. -->
          <svg
            class="h-4 w-auto shrink-0 text-gray-400"
            viewBox="16 64 480 384"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
            ><path
              fill="currentColor"
              fill-rule="evenodd"
              clip-rule="evenodd"
              d="M164 64c-21.289 0-37.183 6.758-49.083 18.831c-11.071 11.233-17.546 26.036-22.792 39.275L23.283 305.692a155 155 0 0 0-2.314 6.324q-.374 1.029-.602 2.068A104 104 0 0 0 16 344c0 57.438 46.562 104 104 104s104-46.562 104-104v-60.461l.04-.01l63.96.01V344c0 57.438 46.562 104 104 104s104-46.562 104-104c0-10.399-1.526-20.441-4.367-29.915c-.325-1.085-2.915-8.392-2.915-8.392l-68.207-181.915l-.636-1.672c-5.246-13.239-11.72-28.042-22.792-39.275C385.183 70.758 369.289 64 348 64c-18.436 0-33.934 7.239-44.611 19.607C292.943 95.707 288 111.638 288 128v34.809h-64V128c0-16.362-4.943-32.293-15.389-44.393C197.934 71.239 182.436 64 164 64M56 344c0-35.346 28.654-64 64-64s64 28.654 64 64s-28.654 64-64 64s-64-28.654-64-64m272 0c0-35.346 28.654-64 64-64s64 28.654 64 64s-28.654 64-64 64s-64-28.654-64-64"
            ></path></svg
          >
          <!-- openDialog() focuses this explicitly, so no `autofocus` attribute
               (and no a11y warning to suppress). -->
          <input
            bind:this={inputEl}
            bind:value={query}
            placeholder="Explore"
            class="flex-1 bg-transparent text-[1.2rem] text-gray-900 placeholder:text-gray-400 focus:outline-none dark:text-gray-100"
          />
          {#if query}
            <button
              onclick={() => (query = "")}
              class="text-gray-400 transition-colors hover:text-gray-600 dark:hover:text-gray-200"
              aria-label="Clear search"
            >
              <X size={16} />
            </button>
          {/if}
          <kbd
            class="mr-2 hidden h-8 items-center gap-1 rounded border border-gray-200 bg-gray-100 px-[0.7rem] font-mono text-gray-400 sm:flex dark:border-gray-700 dark:bg-gray-800"
          >
            <span class="mt-px text-[16px]">⌘</span>
            <span class="text-[13px]">K</span>
          </kbd>
        </div>
        {#if expanded}
          <div class="max-h-[50vh] overflow-y-auto">
            {#if loading && !hasSettled}
              <p class="py-8 text-center text-sm text-gray-400">Searching…</p>
            {:else if results.length > 0}
              <ul class="py-2">
                {#each results as r, i (r.url)}
                  <li>
                    <button
                      onclick={() => go(r.url)}
                      class={`group flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-50 focus:outline-none dark:hover:bg-gray-800 ${i === focused ? "bg-gray-50 dark:bg-gray-800" : ""}`}
                    >
                      <div class="min-w-0 flex-1">
                        <p
                          class="truncate text-sm font-medium text-gray-900 dark:text-gray-100"
                        >
                          {r.title}
                        </p>
                        {#if r.excerpt}
                          <p
                            class="mt-0.5 line-clamp-1 text-xs text-gray-500 dark:text-gray-400"
                          >
                            {@html r.excerpt}
                          </p>
                        {/if}
                      </div>
                      <span
                        class="shrink-0 text-[10px] font-medium tracking-wide text-gray-400 uppercase dark:text-gray-500"
                        >{r.label}</span
                      >
                    </button>
                  </li>
                {/each}
              </ul>
            {:else}
              <p class="py-8 text-center text-sm text-gray-400">
                Oh, maybe I should write about this...
              </p>
            {/if}
          </div>
        {/if}
      </div>
    </div>
  {/if}
</dialog>

<style>
  /* Layout only — the motion is in the component's script. Scoped here rather
     than in global.css because there is no longer anything to style that is not
     part of this component's own tree: the `::backdrop` that forced the rules
     out to a global sheet is now a plain <div>. */
  .search-dialog {
    /* Tailwind's preflight zeroes the margin and the UA's centring with it, so
       every box property is restated rather than inherited from the UA sheet. */
    position: fixed;
    inset: 0;
    width: 100%;
    max-width: none;
    height: 100%;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    overflow: visible;
    /* Dismissal is a tap on the backdrop, so closing goes through a touchscreen
       `click` and would wait out the double-tap-to-zoom window exactly as the
       trigger in Header.astro did. Declared on the dialog rather than per
       element: effective touch-action is the intersection down the ancestor
       chain, so this covers the backdrop, the input and every result row. */
    touch-action: manipulation;
  }

  /* The UA paints its own dimming behind a modal dialog. Ours is the <div>
     below, which can animate; this one cannot, so it must not show. */
  .search-dialog::backdrop {
    background: transparent;
  }

  .search-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.4);
    /* Heavy enough that the page behind reads as texture rather than as text,
       so the eye has nowhere to land but the search. The cost is that a
       full-viewport blur is recomposited every frame of the fade, and radius is
       the knob that decides whether that drops frames on weaker GPUs — which
       reads as sluggishness, not as blur. Firefox is the slow one (bug 1798592),
       so this is the first thing to lower if the exit ever stutters again; it
       ran at 3px, then 8px, before this without complaint.

       Prefixed first, standard last: `astro.config.mjs` declares a browser
       floor (`vite.build.cssTarget`) so the minifier keeps both, and this order
       means the standard property is the survivor if that floor ever goes
       (see MapFrame.astro for the full account). */
    -webkit-backdrop-filter: blur(14px);
    backdrop-filter: blur(14px);
  }

  /* The shell's radius is derived from the input row's height rather than
     written as its own number, because the two are not independent: the shell
     is a pill while the search is empty, and a pill is exactly half its height.
     Given as a literal they drift apart silently — a 2rem radius on a 3.5rem
     row asks for 4rem of curve down a 3.5rem edge, and CSS resolves that
     overrun by scaling every corner to fit (§Overlapping curves). Collapsed,
     that scaling lands back on a pill and looks correct; expanded, the box is
     tall enough that no scaling applies and the radii snap back to their stated
     size. The corners changing on the first result was that snap. */
  .search-shell {
    --search-row-height: 3.5rem;
    border-radius: calc(var(--search-row-height) / 2);
  }

  .search-row {
    height: var(--search-row-height);
  }

  .search-panel {
    position: relative;
    /* Explicit rather than relying on the UA default: the grow/shrink in
       `lift` above must scale from the panel's own center, not drift with
       whatever transform-origin a future rule here might imply. */
    transform-origin: center;
    /* Sits high on a phone: the on-screen keyboard claims roughly the bottom
       half the moment the input takes focus, so the drop that reads as
       comfortable on a desktop viewport pushes the panel into what is left. */
    margin: 3vh auto auto;
    width: min(42rem, 100%);
    padding-inline: 1rem;
  }

  /* Tailwind's `sm` breakpoint — no keyboard to make room for from here up. */
  @media (min-width: 40rem) {
    .search-panel {
      margin-top: 19vh;
    }
  }
</style>
