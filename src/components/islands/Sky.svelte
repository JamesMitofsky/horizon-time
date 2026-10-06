<script lang="ts">
  import { untrack } from "svelte";
  import type { HorizonCoordinates } from "@/lib/horizon-time";
  import {
    CLOUDS,
    DRIFT_FROM,
    DRIFT_TO,
    skyAt,
    type CloudImage,
    type Sky,
  } from "@/lib/sky";
  import cloud1 from "@/assets/sky/cloud-1.webp";
  import cloud3 from "@/assets/sky/cloud-3.webp";
  import paperNoise from "@/assets/sky/paper-noise.webp";

  /**
   * The page's backdrop: the sky over `place` at `at`, pinned behind
   * everything — the moment the page is about, not the viewer's clock, so the
   * planner's sky moves with the time being planned. Until both are known the
   * page keeps its plain ground and shows no clouds, rather than guessing a
   * sky that would then jump.
   */
  let { at, place }: { at: Date | null; place: HorizonCoordinates | null } =
    $props();

  const IMAGES: Record<CloudImage, string> = {
    "cloud-1": cloud1.src,
    "cloud-3": cloud3.src,
  };

  const sky = $derived(at && place ? skyAt(at, place) : null);
  const scheme = $derived(sky?.scheme ?? null);

  /* The sky sets the page's scheme, so the text is always the kind its sky
     calls for (see global.css). Read by itself, so a sky that only changes
     colour leaves the attribute alone. A page that knows its sky on the
     server (Base.astro's `scheme`) already has the same value here. With no
     sky, the attribute goes, and the page falls back to the device's.

     A turn from one scheme to the other happens only where the two read
     equally well (lib/sky.ts), and is crossfaded rather than flipped:
     `data-scheme-turning` lends the page's colours a transition (global.css)
     until every one it started has run, so the text eases over in step with
     the sky beneath it. The sky's first scheme lands outright, as its colour
     does. */
  let turns = 0;
  $effect(() => {
    const root = document.documentElement;
    if (!scheme) {
      delete root.dataset.scheme;
      return;
    }
    const previous = root.dataset.scheme;
    if (previous === scheme) return;
    if (!previous) {
      root.dataset.scheme = scheme;
      return;
    }
    const turn = ++turns;
    root.dataset.schemeTurning = "";
    root.dataset.scheme = scheme;
    void Promise.allSettled(
      document
        .getAnimations()
        .filter((animation) => animation instanceof CSSTransition)
        .map((animation) => animation.finished),
    ).then(() => {
      if (turn === turns) delete root.dataset.schemeTurning;
    });
  });

  $effect(() => () => {
    const root = document.documentElement;
    delete root.dataset.scheme;
    delete root.dataset.schemeTurning;
  });

  /* With no sky yet, the ground stays the page's own. */
  const GROUND = "hsl(var(--background))";

  /* A new sky is not painted over the old all at once: it spreads across the
     screen from where the change in the light comes from, as a disc of the
     new colour with a soft edge, and becomes the ground once it covers it.

     Where that is follows the sun. The sky is drawn facing south — east on
     the left, west on the right, so the sun crosses it the way the planner's
     slider and the clouds run — as a dome squashed into the screen: the
     zenith at the top edge, the horizon along the bottom. A sky growing
     lighter spreads from the sun, and one growing darker from the point
     opposite it, as a real one does: dawn breaks over the sun, but dusk
     rises out of the eastern horizon, the earth's own shadow, while the west
     still glows. Either point, when it is below the horizon, spreads from the
     horizon straight above it, the nearest of the sky to it.

     Changes too close together to each get their own disc, such as the
     planner's slider being dragged, are taken at most every `SPREAD_GAP_MS`,
     the latest one last, so a drag through a dusk reads as ripples of
     darkening rather than one disc per minute of it. */
  const SPREAD_MS = 1200;
  const SPREAD_EASING = "cubic-bezier(0.4, 0, 0.2, 1)";
  const SPREAD_GAP_MS = 150;
  /** How much of a disc's radius is solid colour; the rest is its soft edge,
      fading out. A disc is done once its solid part reaches the far corner. */
  const CORE = 0.6;

  type Tint = Pick<Sky, "color" | "lightness">;

  interface Wash extends Tint {
    id: number;
    /** The disc's centre and full radius, edge included, in pixels. */
    x: number;
    y: number;
    radius: number;
  }

  /* The sky the page opens on lands outright, as it is server-rendered, and
     so does one that goes. */
  let ground = $state<Tint | null>(untrack(() => sky));
  /** The discs still spreading over the ground, newest on top. */
  let washes = $state<Wash[]>([]);
  let washCount = 0;
  let lastSpread = -Infinity;
  let pending: ReturnType<typeof setTimeout> | undefined;

  $effect(() => {
    const next = sky;
    untrack(() => spreadTo(next));
  });

  function spreadTo(next: Sky | null) {
    clearTimeout(pending);
    if (
      !next ||
      !ground ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      ground = next;
      washes = [];
      return;
    }
    const top = washes.at(-1) ?? ground;
    if (next.color === top.color) return;
    const wait = lastSpread + SPREAD_GAP_MS - performance.now();
    if (wait > 0) {
      pending = setTimeout(() => spreadTo(next), wait);
      return;
    }
    lastSpread = performance.now();
    washes.push(washOver(top, next));
  }

  function washOver(from: Tint, to: Sky): Wash {
    const { innerWidth: width, innerHeight: height } = window;
    const source =
      to.lightness >= from.lightness
        ? to.sun
        : { east: -to.sun.east, up: -to.sun.up };
    const x = (width / 2) * (1 - source.east);
    const y = height * (1 - Math.max(source.up, 0));
    const farthest = Math.hypot(
      Math.max(x, width - x),
      Math.max(y, height - y),
    );
    return {
      id: ++washCount,
      color: to.color,
      lightness: to.lightness,
      x,
      y,
      radius: farthest / CORE,
    };
  }

  /* Once a disc covers the screen, it and everything under it is one colour:
     that becomes the ground, in the same update that drops them, so nothing
     shows through in between. Discs started after it carry on over it. */
  function settle(id: number) {
    const index = washes.findIndex((wash) => wash.id === id);
    if (index === -1) return;
    const { color, lightness } = washes[index];
    ground = { color, lightness };
    washes = washes.slice(index + 1);
  }

  /* Grown by a transform alone, which the compositor runs without repainting
     the screen, so a drag's worth of discs costs next to nothing. A disc
     dropped before it is done (one under a newer disc that finished first, or
     the whole sky going) has its animation cancelled, which settles nothing. */
  const spread = (id: number) => (node: HTMLElement) => {
    const animation = node.animate(
      [{ transform: "scale(0)" }, { transform: "scale(1)" }],
      { duration: SPREAD_MS, easing: SPREAD_EASING, fill: "forwards" },
    );
    animation.finished.then(
      () => settle(id),
      () => {},
    );
    return () => animation.cancel();
  };

  /* The page's text turns from one scheme to the other over as long as the
     sky takes to spread (global.css), so the two arrive together. */
  $effect(() => {
    const root = document.documentElement;
    root.style.setProperty("--sky-spread", `${SPREAD_MS}ms`);
    return () => {
      root.style.removeProperty("--sky-spread");
      clearTimeout(pending);
    };
  });

  /* Clouds already decoded when the sky mounts (cached) appear at once; the
     rest fade in as they decode, rather than popping in mid-drift. `instant`
     holds the fade off for the cached ones only until they have been painted,
     so a later change of sky still fades them like the rest. */
  let loaded = $state<Record<number, boolean>>({});
  let instant = $state<Record<number, boolean>>({});
  const checkLoad = (index: number) => (node: HTMLImageElement) => {
    if (!node.complete) return;
    instant[index] = true;
    loaded[index] = true;
    const frame = requestAnimationFrame(() =>
      requestAnimationFrame(() => (instant[index] = false)),
    );
    return () => cancelAnimationFrame(frame);
  };
</script>

<div
  class="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
  aria-hidden="true"
  style:--clouds={sky?.clouds ?? 0}
  style:--drift-from="{DRIFT_FROM}vw"
  style:--drift-to="{DRIFT_TO}vw"
>
  <div class="ground" style:background-color={ground?.color ?? GROUND}></div>
  {#each washes as wash (wash.id)}
    <div
      {@attach spread(wash.id)}
      class="wash"
      style:left="{wash.x - wash.radius}px"
      style:top="{wash.y - wash.radius}px"
      style:width="{wash.radius * 2}px"
      style:height="{wash.radius * 2}px"
      style:--color={wash.color}
      style:--core="{CORE * 100}%"
    ></div>
  {/each}
  <!-- Over every colour rather than painted with each, so a disc spreading
       across the ground moves no grain with it. -->
  <div class="grain" style:background-image="url({paperNoise.src})"></div>
  {#each CLOUDS as cloud, i (i)}
    <img
      {@attach checkLoad(i)}
      class="cloud"
      class:loaded={loaded[i]}
      class:instant={instant[i]}
      src={IMAGES[cloud.image]}
      alt=""
      decoding="async"
      onload={() => (loaded[i] = true)}
      style:top="{cloud.top}vh"
      style:width="{cloud.width}vw"
      style:--cloud-opacity={cloud.opacity}
      style:--duration="{cloud.duration}s"
      style:--delay="{-cloud.head}s"
    />
  {/each}
</div>

<style>
  .ground,
  .grain {
    position: absolute;
    inset: 0;
  }

  .grain {
    background-repeat: repeat;
  }

  /* Solid out to `--core` of its radius, then fading to nothing at its edge.
     Held at nothing until its animation starts (`spread`). */
  .wash {
    position: absolute;
    transform: scale(0);
    background: radial-gradient(
      closest-side,
      var(--color) var(--core),
      transparent
    );
  }

  .cloud {
    position: absolute;
    left: 0;
    height: auto;
    opacity: 0;
    will-change: transform, opacity;
    transform: translate3d(var(--drift-from), 0, 0);
    transition: opacity 700ms ease-out;
    animation: cloud-drift var(--duration) linear var(--delay) infinite;
  }

  /* The cloud's own opacity, dimmed by how dark the sky is. */
  .cloud.loaded {
    opacity: calc(var(--cloud-opacity) * var(--clouds));
  }

  .cloud.instant {
    transition: none;
  }

  @keyframes cloud-drift {
    from {
      transform: translate3d(var(--drift-from), 0, 0);
    }
    to {
      transform: translate3d(var(--drift-to), 0, 0);
    }
  }

  /* Paused rather than removed, so each cloud holds the frame its delay put
     it at — removing the animation would leave every one parked off-screen
     at the start of its drift. */
  @media (prefers-reduced-motion: reduce) {
    .cloud {
      transition: none;
      animation-play-state: paused;
    }
  }
</style>
