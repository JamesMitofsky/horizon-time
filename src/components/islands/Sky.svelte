<script lang="ts">
  import type { HorizonCoordinates } from "@/lib/horizon-time";
  import {
    CLOUDS,
    DRIFT_FROM,
    DRIFT_TO,
    skyAt,
    type CloudImage,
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

  /* Both schemes' tints go to CSS, which picks one by the reader's colour
     scheme, so the sky follows a scheme change without script and renders
     right on the server. With no sky yet, the ground stays the page's own. */
  const GROUND = "hsl(var(--background))";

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
  class="sky pointer-events-none fixed inset-0 -z-10 overflow-hidden"
  aria-hidden="true"
  style:--sky-light={sky?.light.color ?? GROUND}
  style:--sky-dark={sky?.dark.color ?? GROUND}
  style:--clouds-light={sky?.light.clouds ?? 0}
  style:--clouds-dark={sky?.dark.clouds ?? 0}
  style:--paper-noise="url({paperNoise.src})"
  style:--drift-from="{DRIFT_FROM}vw"
  style:--drift-to="{DRIFT_TO}vw"
>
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
  .sky {
    --sky: var(--sky-light);
    --clouds: var(--clouds-light);
    background-color: var(--sky);
    background-image: var(--paper-noise);
    background-repeat: repeat;
    /* Long enough that dragging the planner's slider across a sunset reads as
       the light changing, short enough to keep up with it. */
    transition: background-color 700ms ease-out;
  }

  @media (prefers-color-scheme: dark) {
    .sky {
      --sky: var(--sky-dark);
      --clouds: var(--clouds-dark);
    }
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
    .sky,
    .cloud {
      transition: none;
    }
    .cloud {
      animation-play-state: paused;
    }
  }
</style>
