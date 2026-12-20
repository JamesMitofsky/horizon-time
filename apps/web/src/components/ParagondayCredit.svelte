<script lang="ts">
  /* Rendered on the server only, with no client directive: a line of text and
     a link, with nothing to hydrate. A Svelte component rather than an Astro
     one for its icon, which is the Svelte build of Lucide the islands use.
     Set large and in the text colour, since it is all the info page holds.
     The iOS app repeats this line at the foot of its Settings
     (`apps/ios/HorizonCalendar/ParagondayCredit.swift`): keep the two in step. */
  import { ArrowUpRight } from "@lucide/svelte";

  const HORIZON_TIME_HREF = "https://paragonday.systems/";
</script>

<p class="text-2xl leading-snug text-ink sm:text-3xl">
  An artifact in dialogue with <a
    href={HORIZON_TIME_HREF}
    target="_blank"
    rel="noreferrer noopener"
    class="paragonday-name whitespace-nowrap text-ink italic underline decoration-current/30 decoration-1 underline-offset-4 transition-colors hover:decoration-current/70"
    >Paragonday Systems<ArrowUpRight
      size={22}
      class="mb-1 ml-1 inline opacity-50"
      aria-hidden="true"
    /></a
  >
</p>

<style>
  /* GLC Plantin, for Paragonday Systems' name alone: declared with the
     site's other faces (styles/fonts.css), which says how it was cut. */
  .paragonday-name {
    /* Falls back to the face it would otherwise inherit, so a failed load
       — or a letter outside the subset — reads as the line around it. */
    font-family: "GLC Plantin Paragonday", var(--font-mulish);
  }
</style>
