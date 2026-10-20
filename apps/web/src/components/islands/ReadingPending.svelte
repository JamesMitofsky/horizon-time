<!--
  The shape of a Horizon reading before there is one: a bar where the digits
  will be and a lower, fainter one where the label will, each the length of a
  typical reading's, in the ink the reading will be in — thinned, as a caption
  is, so it holds on every sky. Sized in ems, so it scales with the reading's
  type, and sits on the baseline as the type does. Drawn on the server as the
  page's shape (HorizonNow.astro) and by the island until its reading comes,
  which fades in over it (HorizonNow.svelte). Decorative: the island says in
  words what it is waiting on.

  `stacked`, the default, puts the label's bar under the digits' on a phone,
  as the reading puts its label; the flipside, which stays on one line, sets
  it false.
-->
<script lang="ts">
  let { stacked = true }: { stacked?: boolean } = $props();
</script>

<span class="pending" class:stacked aria-hidden="true">
  <span class="bar digits"></span><span class="label-line"
    ><span class="bar label"></span></span
  >
</span>

<style>
  .pending {
    user-select: none;
  }

  .bar {
    display: inline-block;
    border-radius: 0.1em;
    background: hsl(var(--ink) / 0.12);
  }

  /* About "3:36": the digits' cap height, from the baseline. */
  .digits {
    width: 2.3em;
    height: 0.68em;
  }

  /* About "tilrise": lowercase, so the x-height, and a step fainter, as the
     label is. */
  .label {
    width: 2.9em;
    height: 0.5em;
    margin-left: 0.25em;
    background: hsl(var(--ink) / 0.08);
  }

  /* On a phone the label bar sits under the digits, as the label does
     (`block sm:inline`, HorizonNow.svelte): its wrapper becomes a line of
     its own, a full line box with the bar on its baseline, as the label's
     line has the label. The same width as the `sm` breakpoint. */
  @media (width < 40rem) {
    .stacked .label-line {
      display: block;
    }
    .stacked .label {
      margin-left: 0;
    }
  }
</style>
