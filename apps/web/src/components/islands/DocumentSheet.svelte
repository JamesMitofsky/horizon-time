<script lang="ts">
  import type { DocumentLink, FloatingDocument } from "@/data/documents";

  /**
   * One floating document as a sheet of paper (FloatingDocuments.svelte). Its
   * picture is most of the sheet; under it are its links and any further
   * pictures, and under those, set small over a short rule, its title, as a
   * footnote. The sheet is for leaving by: it never opens, and every link on
   * it opens in a new tab, so the sky and the other sheets stay where the
   * reader left them. The picture leads where the sheet's first link does,
   * so the biggest thing on it can be clicked too. A sheet with more entries
   * than fit scrolls them, under a picture that holds still.
   *
   * Type is sized against the sheet's own width (`cqi`), not the window's, so
   * a sheet reads the same at whatever size the layout gives it. The
   * container itself has no padding: `cqi` counts its content box, so padding
   * there would shrink the very unit it is measured in.
   */
  const { doc }: { doc: FloatingDocument } = $props();

  const lead = $derived(
    doc.entries.find((entry): entry is DocumentLink => entry.kind === "link"),
  );
</script>

{#snippet picture()}
  <img
    src={doc.picture.image.src}
    width={doc.picture.image.width}
    height={doc.picture.image.height}
    alt={doc.picture.alt}
    decoding="async"
    class="h-full w-full rounded-[2px] object-cover object-top ring-1 ring-black/5"
  />
{/snippet}

<div class="@container h-full w-full">
  <div
    class="flex h-full flex-col overflow-hidden rounded-[3px] bg-[#fdfcf9] p-[clamp(0.4rem,5cqi,0.875rem)] text-[#1d1b18] shadow-[0_12px_32px_-8px_rgb(0_0_0/0.35)] ring-1 ring-black/5"
  >
    {#if lead}
      <a
        class="picture block min-h-0 flex-1"
        href={lead.href}
        target="_blank"
        rel="noopener noreferrer"
        tabindex="-1"
      >
        {@render picture()}
      </a>
    {:else}
      <div class="min-h-0 flex-1">{@render picture()}</div>
    {/if}

    <div
      class="mt-[clamp(0.375rem,4cqi,0.75rem)] max-h-[38%] shrink-0 [scrollbar-width:thin] overflow-y-auto overscroll-contain"
    >
      <ul
        class="flex flex-col gap-[clamp(0.25rem,2.5cqi,0.5rem)] text-[clamp(0.7rem,6.5cqi,1rem)] leading-snug"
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

    <!-- The title, as a footnote: small, under a short rule. -->
    <h2
      class="mt-[clamp(0.375rem,4cqi,0.75rem)] shrink-0 truncate border-t border-black/15 pt-[0.35em] font-bitter text-[clamp(0.6rem,5cqi,0.8rem)] leading-tight text-[#1d1b18]/60 italic [border-image:linear-gradient(to_right,rgb(0_0_0/0.15)_2.5rem,transparent_2.5rem)_1]"
    >
      {doc.title}
    </h2>
  </div>
</div>

<style>
  .picture {
    transition: opacity 150ms ease;
  }
  .picture:hover {
    opacity: 0.92;
  }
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
