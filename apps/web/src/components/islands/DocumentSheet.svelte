<script lang="ts">
  import type { FloatingDocument } from "@/data/documents";

  /**
   * One floating document as a sheet of paper (FloatingDocuments.svelte): its
   * title over a rule, then its links and pictures in order. The sheet is for
   * leaving by: it never opens, and every link on it opens in a new tab, so
   * the sky and the other sheets stay where the reader left them. A sheet
   * with more than fits scrolls within itself.
   *
   * Type is sized against the sheet's own width (`cqi`), not the window's, so
   * a sheet reads the same at whatever size the layout gives it. The
   * container itself has no padding: `cqi` counts its content box, so padding
   * there would shrink the very unit it is measured in.
   */
  const { doc }: { doc: FloatingDocument } = $props();
</script>

<div class="@container h-full w-full">
  <div
    class="flex h-full flex-col overflow-hidden rounded-[3px] bg-[#fdfcf9] p-[clamp(0.625rem,8cqi,1.5rem)] text-[#1d1b18] shadow-[0_12px_32px_-8px_rgb(0_0_0/0.35)] ring-1 ring-black/5"
  >
    <h2
      class="line-clamp-3 border-b border-black/10 pb-[0.5em] font-bitter text-[clamp(0.8rem,7.5cqi,1.25rem)] leading-tight font-medium tracking-tight text-pretty"
    >
      {doc.title}
    </h2>

    <div
      class="mt-[clamp(0.5rem,4cqi,1rem)] min-h-0 flex-1 [scrollbar-width:thin] overflow-y-auto overscroll-contain"
    >
      <ul
        class="flex flex-col gap-[clamp(0.375rem,3.5cqi,0.875rem)] text-[clamp(0.7rem,6.5cqi,1rem)] leading-snug"
      >
        {#each doc.entries as entry, i (i)}
          <li>
            {#if entry.kind === "picture"}
              <img
                src={entry.image.src}
                width={entry.image.width}
                height={entry.image.height}
                alt={entry.alt}
                loading="lazy"
                decoding="async"
                class="h-auto w-full rounded-[2px] ring-1 ring-black/5"
              />
            {:else}
              <a
                class="link"
                href={entry.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {entry.label}
              </a>
            {/if}
          </li>
        {/each}
      </ul>
    </div>
  </div>
</div>

<style>
  .link {
    color: #1f4f7a;
    text-decoration: underline;
    text-decoration-color: rgb(31 79 122 / 0.3);
    text-underline-offset: 0.18em;
    overflow-wrap: anywhere;
    transition: text-decoration-color 150ms ease;
  }
  .link:hover,
  .link:focus-visible {
    text-decoration-color: currentColor;
  }
</style>
