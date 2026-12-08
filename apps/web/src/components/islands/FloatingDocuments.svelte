<script lang="ts">
  import { onMount } from "svelte";
  import { fade } from "svelte/transition";
  import { Search } from "@lucide/svelte";
  import type { FloatingDocument } from "@/data/documents";
  import { searchDocuments } from "@/lib/document-search";
  import { layOut, type Field, type Place } from "@/lib/floating-layout";
  import { ViewerLocation } from "@/lib/viewer-location.svelte";
  import Sky from "@/components/islands/Sky.svelte";
  import DocumentSheet, {
    sheetAspect,
  } from "@/components/islands/DocumentSheet.svelte";

  /**
   * A few documents as sheets of paper floating in the sky over the reader,
   * around a search field that narrows them as the reader types
   * (lib/document-search). Each sheet drifts where it stands
   * (lib/floating-layout), shaped to its picture, and is there to leave by:
   * the whole sheet is a link that opens in a new tab (DocumentSheet.svelte),
   * so nothing here ever opens or moves forward.
   *
   * Where the window can't hold every sheet apart even at their smallest (a
   * phone, or a great many sheets), they stack instead into a grid under the
   * field, and the page scrolls. That is decided by measuring, not by a width
   * breakpoint, and for every document rather than for those matching, so
   * typing never flips the page from one layout to the other, moving the
   * field out from under the reader's fingers. Within the scattered layout,
   * the matches are dealt afresh on each keystroke: those still matching
   * glide to their new places, growing into the room the others left, which
   * leave, and any that match again fly back in.
   *
   * The sky is the site's (Sky.svelte), now where the reader is, found the way
   * the site's own pages find it (PageSky.svelte) but without the music those
   * pages play under it, since this page has no switch to turn it off.
   */
  const {
    placeholder,
    documents,
  }: { placeholder: string; documents: FloatingDocument[] } = $props();

  const MINUTE_MS = 60 * 1000;

  /* ------------------------------------------------------------------- sky */

  const here = new ViewerLocation({ withTimeZone: false });
  let now = $state(new Date());

  onMount(() => here.find());

  /* On the wall-clock minute, so the sky keeps moving with the sun. Re-aimed
     each time rather than run as an interval, which would drift. */
  $effect(() => {
    const next = Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS + MINUTE_MS;
    const timer = setTimeout(
      () => (now = new Date()),
      Math.max(0, next - Date.now()),
    );
    return () => clearTimeout(timer);
  });

  /* Background timers are throttled, so a tab coming back catches up at once. */
  onMount(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") now = new Date();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  });

  /* ---------------------------------------------------------------- layout */

  /** Drawn once a visit: the same window always gets the same arrangement,
      and the next visit a new one. */
  const seed = Math.floor(Math.random() * 2 ** 31);

  let plate = $state<HTMLElement | null>(null);
  let field = $state<Field | null>(null);

  /** Rounded down to a multiple of 8, so a phone's toolbar sliding in and out,
      or a sub-pixel resize, doesn't deal the sheets anew. Down and never up:
      a window measured larger than it is would crop the sheets at its edge. */
  const quantise = (v: number) => Math.floor(v / 8) * 8;

  /**
   * The window, and the search field as it stands when it is in the middle
   * of it. Worked out from the field's size rather than read from where it is now,
   * since in the stacked layout it sits at the top instead, and reading its
   * position there would feed the layout its own answer: it could never
   * switch back. `clientWidth` rather than `innerWidth`, which counts a
   * classic scrollbar the sheets can't stand under.
   */
  function measure() {
    if (!plate) return;
    /* While an on-screen keyboard is up, the visible window collapses. Laid
       out into that strip, the sheets would shrink and deal anew under the
       reader's typing, so the layout keeps the window it had. */
    const viewport = window.visualViewport;
    if (viewport && viewport.height < window.innerHeight * 0.75) return;
    const root = document.documentElement;
    const width = quantise(root.clientWidth);
    const height = quantise(root.clientHeight);
    const { width: pw, height: ph } = plate.getBoundingClientRect();
    field = {
      width,
      height,
      blocks: [
        {
          left: (width - pw) / 2,
          top: (height - ph) / 2,
          width: pw,
          height: ph,
        },
      ],
    };
  }

  let frame = 0;
  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      measure();
    });
  }

  onMount(() => {
    measure();
    /* The field changes size for reasons the window's resize never reports:
       its font arriving, or text zoom. */
    const observer = new ResizeObserver(schedule);
    if (plate) observer.observe(plate);
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  });

  let query = $state("");
  let input = $state<HTMLInputElement | null>(null);
  const matches = $derived(searchDocuments(documents, query));

  /** Each sheet's shape, its picture's (DocumentSheet.svelte). */
  const aspectOf = (doc: FloatingDocument) => sheetAspect(doc.picture.image);

  /** Every document laid out: whether the window scatters or stacks them
      (see above), and where they would all stand. */
  const full = $derived(
    field ? layOut(field, documents.map(aspectOf), seed) : null,
  );
  const mode = $derived(full?.mode ?? null);

  /** The matches, scattered: dealt afresh, so they grow into the room the
      others left. Should the deal find no room for them, which fewer sheets
      than fitted all of them rarely can, they keep their places among all
      the documents, which are clear of one another by construction. */
  const scattered = $derived.by((): Place[] | null => {
    if (!field || full?.mode !== "scatter") return null;
    if (matches.length === documents.length) return full.places;
    const layout = layOut(field, matches.map(aspectOf), seed);
    if (layout.mode === "scatter") return layout.places;
    return matches.map((doc) => full.places[documents.indexOf(doc)]);
  });

  /** How a sheet first arrives: from off the window on its own side, later
      for each sheet down the list, so they come in one after another. */
  function arrival(place: Place | null, index: number): string {
    const w = field?.width ?? 0;
    const h = field?.height ?? 0;
    const x = place ? Math.sign(place.x || 1) * w * 0.6 : 0;
    const y = place ? place.y * 0.8 : h * 0.4;
    return `--ex:${x.toFixed(0)}px;--ey:${y.toFixed(0)}px;--edelay:${(index * 0.08).toFixed(2)}s`;
  }

  /* A printable key pressed anywhere but in a field types into the search,
     as on the archive's pages, so a reader can start typing as soon as the
     page is up. Focused mid-keydown, so the key itself lands there. */
  function onKeydown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key.length !== 1) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("input, textarea, select, [contenteditable]")) return;
    input?.focus();
  }
</script>

<svelte:window onresize={schedule} onkeydown={onKeydown} />

<Sky at={here.place ? now : null} place={here.place} standIn />

<!-- One sheet, wherever the layout stands it. -->
{#snippet sheet(doc: FloatingDocument)}
  <div
    class="h-full w-full transition-transform duration-300 hover:scale-[1.02]"
  >
    <DocumentSheet {doc} />
  </div>
{/snippet}

<main class="relative min-h-dvh font-mulish" class:pb-16={mode === "stack"}>
  <!-- The search, on the sky's glass. In the middle of the window when the
       sheets float around it, at the top of the page when they stack. Its
       width doesn't depend on which, since the layout is chosen by measuring
       it. -->
  <div
    class="pointer-events-none z-20 flex justify-center px-4"
    class:fixed={mode !== "stack"}
    class:inset-0={mode !== "stack"}
    class:items-center={mode !== "stack"}
    class:pt-10={mode === "stack"}
    class:invisible={mode === null}
  >
    <div
      bind:this={plate}
      class="pointer-events-auto relative w-[min(22rem,calc(100vw-2rem))]"
    >
      <Search
        size={18}
        class="pointer-events-none absolute top-1/2 left-4 z-10 -translate-y-1/2 text-muted"
        aria-hidden="true"
      />
      <input
        bind:this={input}
        bind:value={query}
        type="search"
        {placeholder}
        aria-label={placeholder}
        autocomplete="off"
        spellcheck="false"
        class="w-full rounded-lg border border-white/40 bg-white/25 py-3 pr-4 pl-11 text-base text-ink shadow-sm backdrop-blur-md transition-colors placeholder:text-muted focus:border-white/60 focus:bg-white/35 focus:ring-1 focus:ring-white/50 focus:outline-none dark:border-white/15 dark:bg-black/20 dark:focus:bg-black/30"
      />
      <!-- Under the field rather than in the flow, so it never changes the
           field's measured size and with it the layout. Only when nothing
           matches, so it never sits over a sheet either. -->
      {#if matches.length === 0}
        <p
          class="absolute inset-x-0 top-full mt-3 text-center text-sm text-muted"
          transition:fade={{ duration: 150 }}
        >
          No documents match.
        </p>
      {/if}
    </div>
  </div>

  {#if scattered && field}
    <div class="pointer-events-none fixed inset-0 z-10 overflow-hidden">
      {#each matches as doc, i (doc.id)}
        {@const place = scattered[i]}
        <div
          class="anchor pointer-events-auto"
          out:fade={{ duration: 200 }}
          style:left={`calc(50% + ${place.x}px)`}
          style:top={`calc(50% + ${place.y}px)`}
          style:width={`${place.width}px`}
          style:height={`${place.height}px`}
          style:rotate={`${place.tilt}deg`}
        >
          <div class="arrive" style={arrival(place, i)}>
            <div class="drift h-full w-full" style={place.drift}>
              {@render sheet(doc)}
            </div>
          </div>
        </div>
      {/each}
    </div>
  {:else if mode === "stack"}
    <div
      class="mx-auto mt-8 grid max-w-3xl grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] items-start gap-5 px-5"
    >
      {#each matches as doc, i (doc.id)}
        <div style:aspect-ratio={`1 / ${aspectOf(doc)}`}>
          <div class="arrive h-full" style={arrival(null, i)}>
            {@render sheet(doc)}
          </div>
        </div>
      {/each}
    </div>
  {/if}
</main>

<style>
  /* A floating sheet's spot: its centre stands at its place, at its size.
     Eases to a new place and size when the sheets are dealt again, rather
     than jumping. */
  .anchor {
    position: absolute;
    translate: -50% -50%;
    transition:
      left 700ms cubic-bezier(0.22, 1, 0.36, 1),
      top 700ms cubic-bezier(0.22, 1, 0.36, 1),
      width 700ms cubic-bezier(0.22, 1, 0.36, 1),
      height 700ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  .anchor > .arrive {
    height: 100%;
  }

  /* Arriving: once, from off the window, settling where it stands. */
  .arrive {
    animation: arrive 1s cubic-bezier(0.16, 1, 0.3, 1) var(--edelay, 0s) both;
  }
  @keyframes arrive {
    from {
      transform: translate(var(--ex, 0), var(--ey, 0));
      opacity: 0;
    }
    to {
      transform: none;
      opacity: 1;
    }
  }

  /* At rest: a gentle, endless drift, each sheet on its own timing. */
  .drift {
    animation: drift var(--dur, 8s) ease-in-out var(--delay, 0s) infinite
      alternate;
  }
  @keyframes drift {
    from {
      transform: none;
    }
    to {
      transform: translate(var(--ddx, 0), var(--ddy, 0)) rotate(var(--drot, 0));
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .arrive,
    .drift {
      animation: none;
    }
    .anchor {
      transition: none;
    }
  }
</style>
