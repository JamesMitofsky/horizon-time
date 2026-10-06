<script lang="ts">
  import { onDestroy, type Snippet } from "svelte";
  import type maplibregl from "maplibre-gl";
  import { getMapContext } from "svelte-maplibre-gl";
  import type { ImageSpec } from "@/lib/map";

  /**
   * Registers this site's SVG sprites with the map, and holds its children back
   * until every one of them is on the GPU — so a symbol layer is never added
   * against an icon that does not exist yet.
   *
   * This exists instead of the library's own `<ImageLoader>` because that
   * component hands the URL to `map.loadImage`, and *MapLibre cannot decode an
   * SVG*: `loadImage` fetches the bytes, wraps them in a `Blob` it labels
   * `image/png` regardless of what they are, and decodes that with
   * `createImageBitmap`. For an SVG the decode throws — MapLibre's own error
   * text says so outright ("Note that SVGs are not supported"). `ImageLoader`
   * logs the rejection and then renders its children anyway, so the failure
   * surfaces as a working, interactive map with no markers on it at all.
   *
   * An `HTMLImageElement` has no such limitation — it has rendered SVG since
   * forever — and `map.addImage` accepts one directly, rasterising it through a
   * canvas. So the fix is to do the loading here rather than hand MapLibre a URL
   * it will mishandle.
   */
  let {
    images,
    children,
  }: { images: Record<string, ImageSpec>; children?: Snippet } = $props();

  const mapCtx = getMapContext();

  /** Ids currently registered with the map, and the URL each was built from. */
  const registered = new Map<string, string>();
  let ready = $state(false);

  /**
   * An `<img>` holding the sprite, sized for the GPU.
   *
   * `addImage` rasterises through `browser.getImageData`, which draws at the
   * element's `width`/`height` — not its intrinsic size. Scaling those by the
   * pixel ratio is what makes a retina sprite crisp: the source is still vector
   * at draw time, so it rasterises at the larger size rather than being blown up
   * from the smaller one.
   */
  async function loadSprite({
    url,
    pixelRatio,
  }: ImageSpec): Promise<HTMLImageElement> {
    const img = new Image();
    img.src = url;
    await img.decode();
    // An SVG without `width`/`height` on its root has no intrinsic size in every
    // engine, and a zero-sized sprite fails inside `addImage` — where it reads as
    // a MapLibre error rather than as the icon it actually is.
    if (!img.naturalWidth || !img.naturalHeight)
      throw new Error(
        "sprite has no intrinsic size — give its <svg> width and height",
      );
    img.width = Math.round(img.naturalWidth * pixelRatio);
    img.height = Math.round(img.naturalHeight * pixelRatio);
    return img;
  }

  /**
   * Resolves once the map has a style to add into.
   *
   * Deliberately *not* `mapCtx.waitForStyleLoaded`. That helper queues onto one
   * array the whole map shares, and drains it with an untried `for` loop that
   * only empties the array after the last callback returns
   * (`contexts.svelte.js`, `_onstyledata`). `map.addSource` fires `styledata`
   * synchronously, so a queued source add re-enters that drain over the array it
   * is still standing in, adds itself a second time, and throws
   * `Source "…" already exists`. The throw escapes the outer loop before the
   * array is cleared, so the queue keeps its entries and replays them —
   * throwing — on every later `styledata`.
   *
   * Anything sharing that queue is starved by the first entry that throws. For
   * sprites the cost is the whole map: the `addImage` never runs, `ready` below
   * never flips, and the source and symbol layer in `children` are never
   * mounted at all. That is a map that draws its basemap perfectly and has no
   * markers on it — the exact failure this component was written to prevent.
   *
   * One listener per wait, owned here, is immune to all of that. It also means
   * `children` mount against an already-loaded style, so the source and layer
   * adds they make take `waitForStyleLoaded`'s synchronous path and never join
   * the shared queue either.
   */
  function whenStyleLoaded(
    map: maplibregl.Map,
    signal: AbortSignal,
  ): Promise<void> {
    if (styleParsed(map)) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        map.off("styledata", onStyleData);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const onStyleData = () => styleParsed(map) && done();
      map.on("styledata", onStyleData);
      signal.addEventListener("abort", done, { once: true });
    });
  }

  /**
   * Whether the style document is parsed — which is all an `addImage` needs.
   *
   * `isStyleLoaded()` is the public form of this question, but it answers a
   * larger one: it is false until every source cache has finished loading too.
   * Waiting for that would hold the markers back behind the basemap's tiles on
   * a slow connection, for a check they do not depend on. `style._loaded` is the
   * narrower flag underneath it, and the same one the library's own gate reads,
   * so a sprite lands at the earliest moment the style can take it — with
   * `isStyleLoaded()` kept as the public fallback if that internal ever moves.
   */
  function styleParsed(map: maplibregl.Map): boolean {
    const parsed = (map.style as unknown as { _loaded?: boolean } | undefined)
      ?._loaded;
    return parsed ?? map.isStyleLoaded();
  }

  /** Resolves once the sprite is actually on the map, not merely decoded. */
  async function addSprite(
    map: maplibregl.Map,
    id: string,
    sprite: HTMLImageElement,
    pixelRatio: number,
    signal: AbortSignal,
  ): Promise<void> {
    // `addImage` needs a style to add into, and this component's children mount
    // before the first `styledata` on a cold map.
    await whenStyleLoaded(map, signal);
    if (signal.aborted) return;
    if (map.hasImage(id)) map.removeImage(id);
    map.addImage(id, sprite, { pixelRatio });
  }

  function unregister(id: string) {
    registered.delete(id);
    if (mapCtx.map?.hasImage(id)) mapCtx.map.removeImage(id);
  }

  $effect(() => {
    const map = mapCtx.map;
    // Read the whole record so a changed icon set re-runs this.
    const specs = Object.entries(images);
    if (!map) return;

    const abort = new AbortController();
    const { signal } = abort;

    // Drop anything that left the set, or whose id now points at a different
    // sprite (a recoloured category, say).
    for (const [id, url] of registered) {
      if (images[id]?.url !== url) unregister(id);
    }

    // An id is claimed in `registered` before its sprite exists, so a second
    // pass does not start the same load again. Anything still only claimed when
    // this pass is torn down has to give the claim back, or the pass that
    // replaces it skips an icon that was never actually added.
    const claimed = new Set<string>();

    const pending = specs
      .filter(([id, spec]) => registered.get(id) !== spec.url)
      .map(async ([id, spec]) => {
        registered.set(id, spec.url);
        claimed.add(id);
        try {
          const sprite = await loadSprite(spec);
          if (signal.aborted || registered.get(id) !== spec.url) return;
          await addSprite(map, id, sprite, spec.pixelRatio, signal);
          claimed.delete(id);
        } catch (err) {
          // Leave the id unregistered so a later pass can retry it, and let the
          // layer render without this one icon rather than not at all.
          registered.delete(id);
          claimed.delete(id);
          console.error(`Map sprite "${id}" failed to load`, err);
        }
      });

    // Children wait for the first full pass only — and for the `addImage` at the
    // end of it, not just the decode, or the layer is still added first. Later
    // additions (a filter widening the set) go onto a map already drawing.
    //
    // `allSettled`, not `all`: one sprite that cannot be installed must not be
    // able to keep every layer in `children` off the map.
    Promise.allSettled(pending).then(() => {
      if (!signal.aborted) ready = true;
    });

    return () => {
      abort.abort();
      for (const id of claimed) registered.delete(id);
    };
  });

  onDestroy(() => {
    for (const id of [...registered.keys()]) unregister(id);
  });
</script>

{#if ready}
  {@render children?.()}
{/if}
