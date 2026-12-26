<!--
  The shape of a line of text before it is known: a bar the length of a
  typical one, as tall as the type's capitals and on its baseline, in the
  ink it will be in, thinned as ReadingPending's are. Holds a full line's
  height wherever it is set, a flex item's included, so the line comes in
  without moving anything. Sized in ems, so it scales with the type around
  it. Drawn on the server, for the planner's clock before the planner has
  mounted (HorizonTimeConverter.astro). Decorative.
-->
<script lang="ts">
  /** The bar's length, in ems of the type around it. */
  let { width }: { width: number } = $props();
</script>

<!-- The zero-width space is the line: a bar alone is only its own height. -->
<span class="pending" aria-hidden="true"
  ><span class="bar" style:width="{width}em"></span>&#8203;</span
>

<style>
  .pending {
    user-select: none;
  }

  .bar {
    display: inline-block;
    height: 0.68em;
    border-radius: 0.1em;
    background: hsl(var(--ink) / 0.12);
  }
</style>
