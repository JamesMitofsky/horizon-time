<script lang="ts">
  /* Rendered on the server only, with no client directive: a line of text and
     a link, with nothing to hydrate. A Svelte component rather than an Astro
     one for its icon, which is the Svelte build of Lucide the islands use.
     The iOS app repeats this line at the foot of its Calendars sheet
     (`apps/ios/HorizonCalendar/CalendarPicker.swift`): keep the two in step. */
  import { ArrowUpRight } from "@lucide/svelte";

  const HORIZON_TIME_HREF = "https://paragonday.systems/";
</script>

<p class="text-sm text-muted">
  An artifact in dialogue with <a
    href={HORIZON_TIME_HREF}
    target="_blank"
    rel="noreferrer noopener"
    class="paragonday-name whitespace-nowrap text-gray-700 italic underline decoration-gray-300 underline-offset-2 transition-colors hover:text-gray-900 hover:decoration-gray-500 dark:text-gray-300 dark:decoration-gray-600 dark:hover:text-gray-100 dark:hover:decoration-gray-400"
    >Paragonday Systems<ArrowUpRight
      size={13}
      class="mb-0.5 ml-0.5 inline opacity-50"
      aria-hidden="true"
    /></a
  >
</p>

<style>
  /* GLC Plantin, for Paragonday Systems' name alone. A commercial face, so the
     file is cut down to exactly what that name needs: its 13 characters, the
     "st" ligature in "Systems", and kerning (8 KB rather than 439 KB). Other
     text set in it falls back to the surrounding face. If the name's text ever
     changes, regenerate it from the original OTF:
       pyftsubset glc-plantin.otf --text="Paragonday Systems" \
         --glyphs=uniFB06 --no-layout-closure --layout-features=kern,liga \
         --no-hinting --desubroutinize --name-IDs=0,1,2 \
         --drop-tables+=FFTM --flavor=woff2
     `--no-layout-closure` keeps the font's other ligatures (æ, œ), which this
     name never triggers, out of the file; `uniFB06` is the one it does use.
     The face is italic, and declared so: the link is italic too, and a face
     declared normal would get a synthetic slant on top of its real one. */
  @font-face {
    font-family: "GLC Plantin Paragonday";
    src: url("../assets/fonts/glc-plantin-italic-paragonday.woff2")
      format("woff2");
    font-style: italic;
    font-weight: 400;
    font-display: swap;
  }

  .paragonday-name {
    /* Falls back to the face it would otherwise inherit, so a failed load
       — or a letter outside the subset — reads as the line around it. */
    font-family: "GLC Plantin Paragonday", var(--font-mulish);
  }
</style>
