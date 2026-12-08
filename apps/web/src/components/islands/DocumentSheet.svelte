<script lang="ts">
  import type { FloatingDocument } from "@/data/documents";

  /**
   * One floating document as a sheet of paper (FloatingDocuments.svelte): its
   * title over a rule, then its links and pictures in order.
   *
   * Closed, it is a picture of the page. Its links are drawn as links but are
   * plain text, since the whole sheet is the one button that opens it, and a
   * link inside a button is neither valid nor clickable on its own; its foot
   * fades out rather than cutting a line or a picture in half. Open, the links
   * are real and the sheet scrolls.
   *
   * Type is sized against the sheet's own width (`cqi`), not the window's, so
   * a closed sheet reads the same at any size the layout gives it and an
   * opened one grows to a size for reading. The container itself has no
   * padding: `cqi` counts its content box, so padding there would shrink the
   * very unit it is measured in.
   */
  const { doc, open }: { doc: FloatingDocument; open: boolean } = $props();

  const hasScheme = (href: string) => /^[a-z][a-z0-9+.-]*:/i.test(href);
</script>

<div class="@container h-full w-full">
  <div
    class="flex h-full flex-col overflow-hidden rounded-[3px] bg-[#fdfcf9] p-[clamp(0.625rem,8cqi,1.75rem)] text-[#1d1b18] shadow-[0_12px_32px_-8px_rgb(0_0_0/0.35)] ring-1 ring-black/5"
  >
    <h2
      class="line-clamp-3 border-b border-black/10 pb-[0.5em] font-bitter text-[clamp(0.8rem,7.5cqi,1.5rem)] leading-tight font-medium tracking-tight text-pretty"
    >
      {doc.title}
    </h2>

    <div
      class="body mt-[clamp(0.5rem,4cqi,1rem)] min-h-0 flex-1"
      class:closed={!open}
      class:overflow-hidden={!open}
      class:overflow-y-auto={open}
      class:overscroll-contain={open}
    >
      <ul
        class="flex flex-col gap-[clamp(0.375rem,3.5cqi,0.875rem)] text-[clamp(0.65rem,6.25cqi,1.0625rem)] leading-snug"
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
            {:else if !open}
              <span class="link">{entry.label}</span>
            {:else if hasScheme(entry.href)}
              <a
                class="link"
                href={entry.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {entry.label}<span aria-hidden="true">&nbsp;↗</span>
              </a>
            {:else}
              <a class="link" href={entry.href}>{entry.label}</a>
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
  }
  a.link:hover {
    text-decoration-color: currentColor;
  }

  /* A closed sheet that runs past its foot fades out there. */
  .body.closed {
    mask-image: linear-gradient(to bottom, black 78%, transparent);
  }
</style>
