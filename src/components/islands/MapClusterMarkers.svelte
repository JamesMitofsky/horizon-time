<script lang="ts" generics="P extends GeoJSON.GeoJsonProperties">
  import type { Snippet } from "svelte";
  import Supercluster from "supercluster";
  import { Marker, getMapContext } from "svelte-maplibre-gl";
  import { scale } from "svelte/transition";
  import { cubicOut } from "svelte/easing";
  import { DEFAULT_CATEGORY_COLOR } from "@/lib/category-colors";

  /**
   * Grouped map points as DOM markers, with real enter and exit transitions.
   *
   * The obvious implementation is a clustered `<GeoJSONSource>` plus a circle
   * and a symbol layer, and that is what this replaced. It cannot animate.
   * MapLibre's `OpacityState` reads `opacity = (skipFade && placed) ? 1 : 0`,
   * and `skipFade` is forced true for any layer with `*-allow-overlap` set —
   * the source comment says so: "If allow-overlap is true, we can show symbols
   * before placement runs on them". So arriving symbols snap to full opacity
   * while the symbols they replace still ramp down over `fadeDuration`: a fade
   * that only runs one way. Turning `allow-overlap` off restores the fade but
   * hands placement to the collision system, which drops overlapping pins
   * outright — measured against this site's own places, about a third of them
   * at city zoom. Neither is acceptable, and neither is tunable.
   *
   * A DOM marker has neither problem. Nothing is ever dropped for overlapping,
   * and `transition:` is just a transition. The cost is one element per point
   * instead of one GPU draw for all of them, which is why this is for maps with
   * dozens of points, not thousands.
   *
   * Clustering itself is supercluster — the same index MapLibre runs internally,
   * used directly so the grouping is available here rather than only inside
   * tiles. That also makes `getClusterExpansionZoom` synchronous: no worker
   * round trip between the click and the camera moving.
   */

  type PointItem = Supercluster.PointFeature<P>;
  type ClusterItem = Supercluster.ClusterFeature<Supercluster.AnyProps>;
  type Item = PointItem | ClusterItem;

  let {
    points,
    radius = 45,
    maxZoom = 13,
    bubbleColor = DEFAULT_CATEGORY_COLOR,
    sortKey = (item: Item) => -item.geometry.coordinates[1],
    pin,
    onpointclick,
  }: {
    /** Points to group. Each needs a stable `id` — it keys the transitions. */
    points: PointItem[];
    /** Grouping distance in screen pixels. */
    radius?: number;
    /** Last zoom at which points are grouped; above it every point stands alone. */
    maxZoom?: number;
    bubbleColor?: string;
    /**
     * Paint order, low to high — the DOM order markers are rendered in, since
     * absolutely-positioned siblings stack by document order. Mirrors what
     * `symbol-sort-key` did on the layer it replaced. Defaults to northern
     * points behind southern ones, so pins overlap the way the ground does.
     */
    sortKey?: (item: Item) => number;
    pin: Snippet<[P, [number, number]]>;
    onpointclick?: (props: P, lnglat: [number, number]) => void;
  } = $props();

  const mapCtx = getMapContext();

  /** Camera ease for a cluster click, in ms. */
  const EXPAND_DURATION = 400;
  /** Enter/exit transition, in ms. Exit is quicker so nothing lingers. */
  const IN_DURATION = 260;
  const OUT_DURATION = 160;
  /** Per-marker intro delay, so a cluster opens as a ripple rather than a slab. */
  const STAGGER = 18;
  const MAX_STAGGER = 140;

  const index = $derived.by(() => {
    const idx = new Supercluster<P>({ radius, maxZoom });
    idx.load(points);
    return idx;
  });

  // Seeded from the live map, not from 0: the effect below only syncs *after*
  // the first render, and a first render grouped at zoom 0 would then correct
  // itself — running a full set of enter/exit transitions on page load for a
  // grouping the visitor never asked to see.
  let zoom = $state(mapCtx.map?.getZoom() ?? 0);

  // Only the zoom is tracked, and the query below covers the whole world.
  //
  // Querying the actual viewport would be the usual thing, and is what you would
  // have to do with thousands of points — but it would also add and remove
  // markers at the edge of the screen on every pan, and each of those would run
  // an enter or exit transition. Points would visibly fade in as you scrolled
  // toward them. At this size the whole set is cheap to hold, so grouping
  // changes only when the zoom does, which is exactly when it should.
  const WORLD: [number, number, number, number] = [-180, -85, 180, 85];

  $effect(() => {
    const map = mapCtx.map;
    if (!map) return;
    const sync = () => (zoom = map.getZoom());
    sync();
    map.on("zoom", sync);
    return () => {
      map.off("zoom", sync);
    };
  });

  // `Math.floor` to match the integer zoom MapLibre would have served tiles at,
  // so the grouping changes on the same boundaries the basemap does.
  const items = $derived(
    index
      .getClusters(WORLD, Math.floor(zoom))
      .sort((a, b) => sortKey(a) - sortKey(b)),
  );

  function isCluster(item: Item): item is ClusterItem {
    return Boolean((item.properties as { cluster?: boolean } | null)?.cluster);
  }

  /** Stable across re-clustering, so a marker that stays put keeps its element. */
  function keyOf(item: Item): string {
    return isCluster(item) ? `c${item.id}` : `p${item.id}`;
  }

  function bubbleSize(count: number): number {
    // Three steps rather than a smooth curve: the reader compares bubbles to
    // each other, and a size they can name ("bigger") beats one they measure.
    return count < 5 ? 30 : count < 15 ? 38 : 48;
  }

  function expand(item: ClusterItem, ev: MouseEvent) {
    // Otherwise the click also reaches the map, whose own handler treats a click
    // on the background as "dismiss whatever is open".
    ev.stopPropagation();
    const map = mapCtx.map;
    if (!map) return;
    map.easeTo({
      center: item.geometry.coordinates as [number, number],
      zoom: index.getClusterExpansionZoom(item.properties.cluster_id),
      duration: EXPAND_DURATION,
    });
  }

  function select(item: PointItem, ev: MouseEvent) {
    ev.stopPropagation();
    onpointclick?.(
      item.properties,
      item.geometry.coordinates as [number, number],
    );
  }

  // The transitions are driven from JS, so a CSS media query cannot cancel them
  // — the durations have to be read here instead. Read once: a visitor changing
  // this setting mid-session is not worth a listener.
  const stillness =
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches;

  const intro = (i: number) => ({
    duration: stillness ? 0 : IN_DURATION,
    delay: stillness ? 0 : Math.min(i * STAGGER, MAX_STAGGER),
    start: 0.4,
    easing: cubicOut,
  });
  const outro = {
    duration: stillness ? 0 : OUT_DURATION,
    start: 0.5,
    easing: cubicOut,
  };

  // Every `scale` below is `|global`, and it has to be. A Svelte transition is
  // local by default, meaning it only plays when its own nearest *block* is what
  // changed. These buttons are handed to `<Marker>` as a snippet, and `Marker`
  // renders it inside an `{#if content}` of its own — so the nearest block is
  // one that is being created for the first time along with the marker, and a
  // local transition reads that as "the parent made me, sit still".
  //
  // Both directions are lost, not just the intro: `pause_children` clears its
  // `local` flag as soon as it descends into a component, so on the way out only
  // `is_global` transitions are collected at all. The symptom of getting this
  // wrong is silence — pins snap to full opacity at the zoom that reveals them,
  // and vanish the same way.
</script>

{#each items as item, i (keyOf(item))}
  {@const lnglat = item.geometry.coordinates as [number, number]}
  {#if isCluster(item)}
    <Marker {lnglat} anchor="center">
      {#snippet content()}
        <button
          type="button"
          class="bubble"
          style:--size="{bubbleSize(item.properties.point_count)}px"
          style:background={bubbleColor}
          aria-label="{item.properties.point_count} places here — zoom in"
          onclick={(ev) => expand(item, ev)}
          in:scale|global={intro(i)}
          out:scale|global={outro}
        >
          {item.properties.point_count_abbreviated}
        </button>
      {/snippet}
    </Marker>
  {:else}
    <Marker {lnglat} anchor="bottom">
      {#snippet content()}
        <button
          type="button"
          class="pin"
          onclick={(ev) => select(item, ev)}
          in:scale|global={intro(i)}
          out:scale|global={outro}
        >
          {@render pin(item.properties, lnglat)}
        </button>
      {/snippet}
    </Marker>
  {/if}
{/each}

<style>
  .bubble,
  .pin {
    display: block;
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
  }

  /* The pin's own tip is its anchor, so it should grow out of the ground rather
     than out of its middle. */
  .pin {
    transform-origin: bottom center;
    line-height: 0;
  }

  .bubble {
    width: var(--size);
    height: var(--size);
    border-radius: 50%;
    color: #fff;
    font-weight: 700;
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
    /* A ring, not a shadow: a flat disc has no silhouette of its own, and has to
       hold its edge over both the pale land and the water of the basemap. */
    box-shadow:
      0 0 0 2.5px rgb(255 255 255 / 0.9),
      0 1px 3px rgb(0 0 0 / 0.3);
  }
</style>
