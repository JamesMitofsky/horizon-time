<script lang="ts">
  import { onMount, tick } from "svelte";
  import { X, ChevronLeft, ChevronRight } from "@lucide/svelte";

  type GalleryItem = {
    src: string;
    srcset?: string;
    sizes?: string;
    width?: number;
    height?: number;
    alt: string;
    /** Root-relative path to a video; when set, `src` is its poster frame. */
    video?: string;
    caption?: string;
    /** Human-readable capture date, pre-formatted at build time. */
    date?: string;
    /** Same date as an ISO string, for the <time> element's datetime. */
    dateTime?: string;
  };

  let { galleryId, items }: { galleryId: string; items: GalleryItem[] } =
    $props();

  let dialogEl: HTMLDialogElement | undefined = $state();
  let index = $state(0);
  // Content stays mounted after the first open so the close transition has
  // something to animate out (unmounting on `close` would pop it away).
  let hasOpened = $state(false);
  let isOpen = $state(false);
  // The opener lives in the static Astro markup, outside this island, so the
  // dialog's own focus restoration can't reach it — track and restore it here.
  let trigger: HTMLElement | null = null;
  let videoEl: HTMLVideoElement | undefined = $state();

  const current = $derived(items[index]);

  async function open(i: number) {
    index = i;
    hasOpened = true;
    await tick();
    if (dialogEl && !dialogEl.open) dialogEl.showModal();
    isOpen = true;
  }

  function close() {
    dialogEl?.close();
  }

  function step(delta: number) {
    index = (index + delta + items.length) % items.length;
  }

  function onClose() {
    isOpen = false;
    // Content stays mounted after close so it can animate out, which would
    // otherwise leave a video playing (and audible) behind the closed dialog.
    videoEl?.pause();
    trigger?.focus();
    trigger = null;
  }

  // Clicks on the `::backdrop` pseudo-element are dispatched to the <dialog>
  // itself; anything on the content lands on a descendant instead.
  function onDialogClick(event: MouseEvent) {
    if (event.target === dialogEl) close();
  }

  function onKeydown(event: KeyboardEvent) {
    if (items.length < 2) return;
    // A focused <video> uses the arrow keys to seek; don't steal them.
    if ((event.target as HTMLElement | null)?.closest("video")) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      step(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      step(1);
    }
  }

  // Horizontal swipe between images. Mouse drags are ignored so text selection
  // and the nav buttons keep working on the desktop layout.
  let swipeStartX = 0;
  let swipePointerId: number | null = null;

  function onPointerDown(event: PointerEvent) {
    if (event.pointerType === "mouse" || items.length < 2) return;
    // Dragging a video's scrub bar travels well past the swipe threshold, so
    // a swipe that starts on the player must not also change images.
    if ((event.target as HTMLElement | null)?.closest("video")) return;
    swipePointerId = event.pointerId;
    swipeStartX = event.clientX;
  }

  function onPointerUp(event: PointerEvent) {
    if (swipePointerId !== event.pointerId) return;
    const deltaX = event.clientX - swipeStartX;
    swipePointerId = null;
    if (Math.abs(deltaX) > 60) step(deltaX < 0 ? 1 : -1);
  }

  // `showModal()` blocks interaction with the page but not wheel scrolling,
  // so the background would still drift under the dialog.
  $effect(() => {
    if (!isOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  });

  // Warm the neighbours so arrow/swipe navigation paints instantly.
  $effect(() => {
    if (!isOpen || items.length < 2) return;
    for (const delta of [-1, 1]) {
      const neighbour = items[(index + delta + items.length) % items.length];
      if (!neighbour) continue;
      const image = new Image();
      if (neighbour.srcset) image.srcset = neighbour.srcset;
      if (neighbour.sizes) image.sizes = neighbour.sizes;
      image.src = neighbour.src;
    }
  });

  onMount(() => {
    // The cards are server-rendered Astro markup, so this island reaches them
    // by id and delegates one listener instead of hydrating every card.
    const root = document.getElementById(galleryId);
    if (!root) return;

    function onRootClick(event: MouseEvent) {
      const opener = (event.target as HTMLElement | null)?.closest<HTMLElement>(
        "[data-gallery-open]",
      );
      if (!opener) return;
      trigger = opener;
      open(Number(opener.dataset.galleryOpen));
    }

    root.addEventListener("click", onRootClick);
    // Unhides the openers: without JS the cards stay plain, readable figures.
    root.dataset.galleryReady = "";

    return () => {
      root.removeEventListener("click", onRootClick);
      delete root.dataset.galleryReady;
    };
  });
</script>

<dialog
  bind:this={dialogEl}
  class="gallery-lightbox"
  aria-label="Image viewer"
  onclose={onClose}
  onclick={onDialogClick}
  onkeydown={onKeydown}
>
  {#if hasOpened && current}
    <div
      class="relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-xl bg-card text-card-foreground md:flex-row"
    >
      <div
        class="relative flex min-h-0 flex-1 items-center justify-center bg-neutral-950"
        onpointerdown={onPointerDown}
        onpointerup={onPointerUp}
      >
        <!-- Keyed on the source so switching items tears down the old media
             rather than reusing the element, which would otherwise carry a
             video's playback position onto the next one. -->
        {#key current.src}
          {#if current.video}
            <!-- No `poster` and no width/height: those describe the card's
                 poster frame, which is cropped to the gallery's 3:4 to sit
                 flush with the photo cards, while the video itself is 9:16.
                 Feeding either to the player would box it at the wrong ratio.
                 The browser sizes it from the video's own metadata instead. -->
            <!-- svelte-ignore a11y_media_has_caption -->
            <video
              bind:this={videoEl}
              src={current.video}
              controls
              autoplay
              muted
              loop
              playsinline
              preload="metadata"
              aria-label={current.alt}
              class="max-h-[52vh] max-w-full object-contain md:max-h-[92vh]"
            ></video>
          {:else}
            <img
              src={current.src}
              srcset={current.srcset}
              sizes={current.sizes}
              alt={current.alt}
              width={current.width}
              height={current.height}
              decoding="async"
              class="max-h-[52vh] max-w-full object-contain md:max-h-[92vh]"
            />
          {/if}
        {/key}

        {#if items.length > 1}
          <p
            class="pointer-events-none absolute bottom-3 left-3 rounded-full bg-black/55 px-2.5 py-1 text-xs text-white tabular-nums backdrop-blur-sm"
          >
            {index + 1} / {items.length}
          </p>
          <button
            type="button"
            class="gallery-lightbox__nav left-3"
            aria-label="Previous image"
            onclick={() => step(-1)}
          >
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <button
            type="button"
            class="gallery-lightbox__nav right-3"
            aria-label="Next image"
            onclick={() => step(1)}
          >
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        {/if}
      </div>

      {#if current.caption || current.date}
        <div
          class="min-h-0 w-full shrink-0 overflow-y-auto border-t border-border p-5 md:w-80 md:border-t-0 md:border-l md:p-6 lg:w-96"
        >
          {#if current.date}
            <time
              datetime={current.dateTime}
              class="mb-2 block text-xs text-muted-foreground"
            >
              {current.date}
            </time>
          {/if}
          {#if current.caption}
            <p class="text-sm leading-relaxed">{current.caption}</p>
          {/if}
        </div>
      {/if}

      <button
        type="button"
        class="absolute top-3 right-3 grid h-9 w-9 place-items-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-colors hover:bg-black/75 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        aria-label="Close image viewer"
        onclick={close}
      >
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  {/if}
</dialog>
