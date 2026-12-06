<script lang="ts">
  /* Rendered on the server only, with no client directive: a line of text and
     a link, with nothing to hydrate. A Svelte component rather than an Astro
     one for its icon, which is the Svelte build of Lucide the islands use.
     The iOS app repeats this line at the foot of its Settings
     (`apps/ios/HorizonCalendar/ParagondayCredit.swift`): keep the two in step. */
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
  /* GLC Plantin, for Paragonday Systems' name alone: declared with the
     site's other faces (styles/fonts.css), which says how it was cut. */
  .paragonday-name {
    /* Falls back to the face it would otherwise inherit, so a failed load
       — or a letter outside the subset — reads as the line around it. */
    font-family: "GLC Plantin Paragonday", var(--font-mulish);
  }
</style>
