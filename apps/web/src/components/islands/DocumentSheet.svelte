<script module lang="ts">
  import type { DocumentImage } from "@/data/documents";

  /* The sheet's measures, as shares of its own width (`cqi`): its margin of
     paper, and the strip under the picture its title sits in (gap, rule,
     one line of type). `sheetAspect` adds them up, so the layout can give a
     sheet the shape of its picture. */
  const MARGIN = 0.045;
  const TITLE_GAP = 0.035;
  const TITLE_SIZE = 0.065;
  const TITLE_LEADING = 1.25;
  const TITLE_RULE_GAP = 0.35;
  const TITLE_STRIP = TITLE_GAP + TITLE_SIZE * (TITLE_LEADING + TITLE_RULE_GAP);

  /** A sheet's height over its width: its picture, uncropped, across the
      sheet inside its margin, and the strip under it for its title. On the
      smallest sheets, where the title's floor stops it shrinking with the
      sheet, the picture gives up the difference, cropped a few pixels from
      its foot. */
  export function sheetAspect(image: DocumentImage): number {
    return (
      (1 - 2 * MARGIN) * (image.height / image.width) + 2 * MARGIN + TITLE_STRIP
    );
  }
</script>

<script lang="ts">
  import type { FloatingDocument } from "@/data/documents";

  /**
   * One floating document as a sheet of paper (FloatingDocuments.svelte):
   * its picture, shown whole, the sheet shaped to it (`sheetAspect`), and
   * under it, set small over a short rule like a footnote, its title. The
   * whole sheet is one link, opening in a new tab, so the sky and the other
   * sheets stay where the reader left them.
   *
   * Sized against the sheet's own width (`cqi`), not the window's, so a
   * sheet reads the same at whatever size the layout gives it. The container
   * itself has no padding: `cqi` counts its content box, so padding there
   * would shrink the very unit it is measured in.
   */
  const { doc }: { doc: FloatingDocument } = $props();

  const pct = (share: number) => `${(share * 100).toFixed(2)}cqi`;
</script>

<div class="@container h-full w-full">
  <a
    href={doc.href}
    target="_blank"
    rel="noopener noreferrer"
    class="sheet flex h-full flex-col overflow-hidden rounded-[3px] bg-[#fdfcf9] text-[#1d1b18] no-underline shadow-[0_12px_32px_-8px_rgb(0_0_0/0.35)] ring-1 ring-black/5"
    style:padding={pct(MARGIN)}
  >
    <img
      src={doc.picture.image.src}
      width={doc.picture.image.width}
      height={doc.picture.image.height}
      alt={doc.picture.alt}
      decoding="async"
      draggable="false"
      class="min-h-0 w-full flex-1 rounded-[2px] object-cover object-top ring-1 ring-black/5"
    />
    <!-- The title, as a footnote: small, under a short rule. -->
    <span
      class="title shrink-0 truncate font-bitter text-[#1d1b18]/65 italic"
      style:margin-top={pct(TITLE_GAP)}
      style:padding-top={`${TITLE_RULE_GAP}em`}
      style:font-size={`max(0.6rem, ${pct(TITLE_SIZE)})`}
      style:line-height={TITLE_LEADING}
    >
      {doc.title}
    </span>
  </a>
</div>

<style>
  .sheet {
    transition: box-shadow 200ms ease;
  }
  .sheet:hover {
    box-shadow: 0 16px 36px -8px rgb(0 0 0 / 0.42);
  }
  /* The footnote's short rule: a border drawn only part way across. */
  .title {
    border-top: 1px solid;
    border-image: linear-gradient(
        to right,
        rgb(0 0 0 / 0.15) 2.5rem,
        transparent 2.5rem
      )
      1;
  }
</style>
