<script lang="ts">
  // Exhibit scaffolding, not lifted code: rosm has no equivalent, because there
  // the run map *is* the page and loading it eagerly is the right call.
  //
  // Here it is the last of three exhibits, below the fold, and the heaviest
  // thing on the site by an order of magnitude — MapLibre is ~1MB minified, and
  // several times that unminified in dev. `client:only` would fetch and parse
  // all of it the moment the page is reached, on the main thread, which is
  // exactly when the reader is trying to arrive.
  //
  // `client:only` is not optional for the map itself: `DemoRunMap` picks its
  // opening zoom off a `matchMedia` breakpoint while it is being constructed, so
  // there is no server render of it to hydrate. This wrapper is the way to get
  // visibility-gating anyway — it is plain enough to server-render to nothing,
  // takes `client:visible` itself, and only then imports the map.
  //
  // Nothing is hidden by the wait: `MapFrame` is holding a pre-rendered picture
  // of this map's exact opening view from the page's first paint, and the live
  // map dissolves out from under it whenever it arrives.
  import type { Component } from "svelte";

  let RunMap = $state<Component | null>(null);

  // An effect rather than `onMount` so a teardown mid-flight is expressible: the
  // import is a network fetch of a megabyte, and a reader who scrolls past and
  // navigates away before it lands should not have it assigned into a component
  // that is gone.
  $effect(() => {
    let live = true;
    import("./DemoRunMap.svelte").then((m) => {
      if (live) RunMap = m.default;
    });
    return () => {
      live = false;
    };
  });
</script>

<!-- Always rendered, even before the map arrives, because this element is what
     `client:visible` is watching. A component that server-renders to nothing
     gives its `<astro-island>` no box, and an IntersectionObserver on a
     zero-area target never reports it as intersecting — so the island would sit
     there forever waiting to become visible, and the map it is gating would
     never load at all. -->
<div class="deferred-run-map">
  {#if RunMap}
    <RunMap />
  {/if}
</div>

<style>
  .deferred-run-map {
    width: 100%;
    height: 100%;
  }
</style>
