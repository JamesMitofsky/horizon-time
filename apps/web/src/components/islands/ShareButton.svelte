<script module lang="ts">
  /** A bare glyph in a round hit area, darkening on hover. */
  const ICON_CLASS =
    "grid size-8 place-items-center rounded-full text-muted transition-colors hover:text-ink focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:outline-none disabled:cursor-default disabled:opacity-40 disabled:hover:text-muted dark:focus-visible:ring-gray-500";
</script>

<script lang="ts">
  import { onDestroy } from "svelte";
  import { prefersReducedMotion } from "svelte/motion";
  import { fade, fly } from "svelte/transition";
  import { Check, Share, X } from "@lucide/svelte";

  let {
    url,
    title,
    name = "Share",
    iconOnly = false,
    class: buttonClass = iconOnly ? ICON_CLASS : "button-primary",
  }: {
    /** The absolute link to share, or null while there is nothing whole to
        share — the button is disabled until there is. */
    url: string | null;
    /** What a share sheet names the link as. */
    title?: string;
    /** What the button says on hover, where "Share" alone wouldn't say
        what is shared. */
    name?: string;
    /** Only the glyph, with no label or button behind it, for a corner of a
        card rather than a place of its own. The label is still its name on
        hover, and what came of a press is said in a note over it. */
    iconOnly?: boolean;
    /** The button's look: the site's main button (or, icon only, a bare
        glyph), unless the page drawing it has its own (the call service's,
        apps/call). */
    class?: string;
  } = $props();

  /** How long the copied (or shared, or failed) mark stays up before the button reads as
      itself again. */
  const CONFIRM_MS = 2000;

  type Status = "idle" | "copied" | "shared" | "failed";

  let status = $state<Status>("idle");
  /** The face that was up before this one, which is still on its way out. */
  let previous = $state<Status | null>(null);
  let reset: ReturnType<typeof setTimeout> | undefined;

  const set = (next: Status) => {
    if (next === status) return;
    previous = status;
    status = next;
  };

  const show = (next: Status) => {
    clearTimeout(reset);
    set(next);
    reset = setTimeout(() => set("idle"), CONFIRM_MS);
  };

  /* The system share sheet where there is one, since it reaches the apps a
     link is actually sent through; the clipboard everywhere else. Dismissing
     the sheet is the reader changing their mind, not a failure, so it falls
     back to nothing. The sheet never says where the link went, its own Copy
     included, so all that can be said after it is that it was shared. */
  async function share() {
    if (!url) return;
    if (navigator.share) {
      try {
        await navigator.share(title === undefined ? { url } : { url, title });
        show("shared");
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        // Any other refusal (no user activation left, a blocked origin) falls
        // through to copying, so the button still does something.
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      show("copied");
    } catch {
      show("failed");
    }
  }

  const faces = [
    { status: "idle", label: "Share", Icon: Share },
    { status: "copied", label: "Link copied", Icon: Check },
    { status: "shared", label: "Shared", Icon: Check },
    { status: "failed", label: "Couldn't copy", Icon: X },
  ] as const;

  const label = $derived(faces.find((face) => face.status === status)!.label);

  onDestroy(() => clearTimeout(reset));
</script>

<!-- Every face is drawn, stacked in one cell, so the button is always as
     wide as its widest face and the heading beside it never shifts; only
     the one up shows. The one leaving rises out as the next rises in from
     below, and the rest wait below, out of sight. -->
<button
  type="button"
  class={buttonClass}
  onclick={share}
  disabled={!url}
  title={name}
>
  <span class="relative grid">
    {#each faces as face (face.status)}
      <span
        class="face"
        class:up={face.status === status}
        class:leaving={face.status === previous && face.status !== status}
        class:check={face.Icon === Check}
        aria-hidden="true"
      >
        <face.Icon size={iconOnly ? 18 : 16} />
        {#if !iconOnly}{face.label}{/if}
      </span>
    {/each}
    {#if iconOnly && status !== "idle"}
      <!-- Over the glyph, out of the layout, and lined up with the button's
           right edge, since it sits in a card's right corner: a glyph this
           small changing is easily missed. -->
      <span
        class="pointer-events-none absolute -right-1.5 bottom-full z-10 mb-2 rounded-full bg-gray-900 px-3 py-1.5 text-xs leading-none font-semibold whitespace-nowrap text-white shadow-lg dark:bg-white dark:text-gray-900"
        aria-hidden="true"
        in:fly={{ y: prefersReducedMotion.current ? 0 : 6, duration: 220 }}
        out:fade={{ duration: 160 }}
      >
        {label}
      </span>
    {/if}
  </span>
  <span class="sr-only" aria-live="polite">{label}</span>
</button>

<style>
  .face {
    grid-area: 1 / 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;

    /* Waiting below. It snaps here once out of sight, so the next time it
       comes up it rises from below like any other. */
    opacity: 0;
    transform: translateY(70%);
    filter: blur(2px);
    transition: none;
  }

  .face.up {
    opacity: 1;
    transform: none;
    filter: none;
    transition:
      opacity 220ms ease-out 60ms,
      transform 320ms cubic-bezier(0.2, 0.8, 0.2, 1),
      filter 220ms ease-out 60ms;
  }

  /* Faded out quicker than the next fades in, and before it starts, so the
     two are never read on top of each other. */
  .face.leaving {
    opacity: 0;
    transform: translateY(-70%);
    filter: blur(2px);
    transition:
      opacity 140ms ease-out,
      transform 260ms cubic-bezier(0.4, 0, 1, 1),
      filter 140ms ease-out;
  }

  /* The check draws itself as it arrives. Lucide's check is a path a little
     under 23 units long, so a dash of 24 covers all of it. */
  .check :global(path) {
    stroke-dasharray: 24;
    stroke-dashoffset: 0;
  }

  .check:not(.up, .leaving) :global(path) {
    stroke-dashoffset: 24;
  }

  .check.up :global(path) {
    transition: stroke-dashoffset 300ms cubic-bezier(0.6, 0, 0.3, 1) 120ms;
  }

  /* No travel where motion is turned down: the faces only cross-fade. */
  @media (prefers-reduced-motion: reduce) {
    .face,
    .face.up,
    .face.leaving {
      transform: none;
      filter: none;
    }

    .check :global(path) {
      stroke-dashoffset: 0 !important;
    }
  }
</style>
