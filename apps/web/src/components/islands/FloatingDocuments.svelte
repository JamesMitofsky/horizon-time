<script lang="ts">
  import { onMount, tick } from "svelte";
  import { crossfade, fade } from "svelte/transition";
  import { cubicInOut } from "svelte/easing";
  import type { FloatingDocument } from "@/data/documents";
  import { layOut, type Field, type Place } from "@/lib/floating-layout";
  import { ViewerLocation } from "@/lib/viewer-location.svelte";
  import Sky from "@/components/islands/Sky.svelte";
  import DocumentSheet from "@/components/islands/DocumentSheet.svelte";

  /**
   * A few documents as sheets of paper floating in the sky over the reader,
   * around a plate naming the page. Each sheet drifts where it stands
   * (lib/floating-layout), and opens when clicked: it travels to the middle
   * of the window and grows into a page that can be read, its links followed
   * and its length scrolled, over a dimmed sky. Escape, or a click anywhere
   * off it, puts it back where it came from.
   *
   * Where the window can't hold every sheet apart even at their smallest (a
   * phone, or a great many sheets), they stack instead into a grid under the
   * plate, and the page scrolls. That is decided by measuring, not by a width
   * breakpoint, so it holds for any window and any number of documents.
   *
   * The sky is the site's (Sky.svelte), now where the reader is, found the way
   * the site's own pages find it (PageSky.svelte) but without the music those
   * pages play under it, since this page has no switch to turn it off.
   */
  const { title, documents }: { title: string; documents: FloatingDocument[] } =
    $props();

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
   * The window, and the plate as it stands when it is in the middle of it.
   * Worked out from the plate's size rather than read from where it is now,
   * since in the stacked layout it sits at the top instead, and reading its
   * position there would feed the layout its own answer: it could never
   * switch back. `clientWidth` rather than `innerWidth`, which counts a
   * classic scrollbar the sheets can't stand under.
   */
  function measure() {
    if (!plate) return;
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
    /* The plate changes size for reasons the window's resize never reports:
       its font arriving, or text zoom. */
    const observer = new ResizeObserver(schedule);
    if (plate) observer.observe(plate);
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  });

  const layout = $derived(field ? layOut(field, documents.length, seed) : null);
  const scattered = $derived(layout?.mode === "scatter" ? layout : null);

  /** How a sheet first arrives: from off the window on its own side, later
      for each sheet down the list, so they come in one after another. */
  function arrival(place: Place | null, index: number): string {
    const w = field?.width ?? 0;
    const h = field?.height ?? 0;
    const x = place ? Math.sign(place.x || 1) * w * 0.6 : 0;
    const y = place ? place.y * 0.8 : h * 0.4;
    return `--ex:${x.toFixed(0)}px;--ey:${y.toFixed(0)}px;--edelay:${(index * 0.08).toFixed(2)}s`;
  }

  /* ------------------------------------------------------------ open/close */

  let openId = $state<string | null>(null);
  /** The open document, held through its own exit: `openId` is null the
      moment the sheet closes, but the sheet stays mounted to travel back to
      its place, and its transition reads which document it is the whole way
      there. Set as the sheet opens, before `openId`, so the first frame of
      the open sheet is already this document's. */
  let shownDoc = $state<FloatingDocument | null>(null);
  let openSheet = $state<HTMLElement | null>(null);

  /** The sheet travels between its place and the middle of the window as one
      piece of paper: the closed one is sent as the open one is received, and
      back. With no counterpart to travel to, it fades. */
  const [send, receive] = crossfade({
    duration: 480,
    easing: cubicInOut,
    fallback: (node) => fade(node, { duration: 200 }),
  });

  async function openDocument(doc: FloatingDocument) {
    shownDoc = doc;
    openId = doc.id;
    await tick();
    openSheet?.focus({ preventScroll: true });
  }

  async function close() {
    const id = openId;
    if (id === null) return;
    openId = null;
    await tick();
    document
      .querySelector<HTMLElement>(`[data-document="${CSS.escape(id)}"]`)
      ?.focus({ preventScroll: true });
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === "Escape" && openId !== null) {
      event.preventDefault();
      void close();
    }
  }
</script>

<svelte:window onresize={schedule} onkeydown={onKeydown} />

<Sky at={here.place ? now : null} place={here.place} standIn />

<!-- One sheet, closed, wherever the layout stands it. The button is what
     travels when it opens, so it is the one carrying the crossfade; the drift
     is its parent's, so the two animations never fight over one transform. -->
{#snippet closedSheet(doc: FloatingDocument)}
  {#if openId !== doc.id}
    <button
      type="button"
      data-document={doc.id}
      aria-label={`Open ${doc.title}`}
      class="block h-full w-full cursor-pointer touch-manipulation text-left transition-transform duration-300 hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white/80"
      in:receive={{ key: doc.id }}
      out:send={{ key: doc.id }}
      onclick={() => openDocument(doc)}
    >
      <DocumentSheet {doc} open={false} />
    </button>
  {/if}
{/snippet}

<main
  class="relative min-h-dvh font-mulish"
  class:pb-16={layout?.mode === "stack"}
>
  <!-- The page's name, on the sky's glass. In the middle of the window when
       the sheets float around it, at the top of the page when they stack. -->
  <div
    class="pointer-events-none z-20 flex justify-center px-4"
    class:fixed={layout?.mode !== "stack"}
    class:inset-0={layout?.mode !== "stack"}
    class:items-center={layout?.mode !== "stack"}
    class:pt-10={layout?.mode === "stack"}
    class:invisible={layout === null}
  >
    <h1
      bind:this={plate}
      class="pointer-events-auto rounded-lg border border-white/40 bg-white/25 px-6 py-3 font-bitter text-2xl tracking-tight text-ink shadow-sm backdrop-blur-md dark:border-white/15 dark:bg-black/20"
    >
      {title}
    </h1>
  </div>

  {#if scattered && field}
    <div
      class="pointer-events-none fixed inset-0 z-10 overflow-hidden"
      style:--card-w={`${scattered.cardW}px`}
      style:--card-h={`${scattered.cardH}px`}
    >
      {#each documents as doc, i (doc.id)}
        {@const place = scattered.places[i]}
        <div
          class="anchor pointer-events-auto"
          style:left={`calc(50% + ${place.x}px)`}
          style:top={`calc(50% + ${place.y}px)`}
          style:rotate={`${place.tilt}deg`}
        >
          <div class="arrive" style={arrival(place, i)}>
            <div class="drift h-full w-full" style={place.drift}>
              {@render closedSheet(doc)}
            </div>
          </div>
        </div>
      {/each}
    </div>
  {:else if layout?.mode === "stack"}
    <div
      class="mx-auto mt-8 grid max-w-3xl grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-5 px-5"
    >
      {#each documents as doc, i (doc.id)}
        <div class="aspect-[210/297]">
          <div class="arrive h-full" style={arrival(null, i)}>
            {@render closedSheet(doc)}
          </div>
        </div>
      {/each}
    </div>
  {/if}

  {#if openId !== null && shownDoc}
    <button
      type="button"
      aria-label="Close"
      class="fixed inset-0 z-40 cursor-default bg-black/30"
      transition:fade={{ duration: 250 }}
      onclick={close}
    ></button>
    <div
      class="pointer-events-none fixed inset-0 z-50 grid place-items-center p-[5vmin]"
    >
      <div
        bind:this={openSheet}
        tabindex="-1"
        class="open-sheet pointer-events-auto outline-none"
        in:receive={{ key: shownDoc.id }}
        out:send={{ key: shownDoc.id }}
      >
        <DocumentSheet doc={shownDoc} open />
      </div>
    </div>
  {/if}
</main>

<style>
  /* A floating sheet's spot: its centre stands at its place. Eases to a new
     place when a resize deals the sheets again, rather than jumping. */
  .anchor {
    position: absolute;
    width: var(--card-w);
    height: var(--card-h);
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

  /* The opened page: a sheet of A4 as large as the window allows, up to a
     width that still reads comfortably. */
  .open-sheet {
    width: min(90vw, calc(90dvh * 210 / 297), 40rem);
    aspect-ratio: 210 / 297;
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
