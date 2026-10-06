<script lang="ts" module>
  import { GLOW_STOPS, type GlowCentre } from "@/lib/sky";

  /* The glow's colours, and where it sits — its centre and reach, as
     percentages of the screen — as custom properties the gradient reads.
     Registered with their types, which is what lets a transition ease them
     from one sky to the next: a gradient can't be transitioned itself, and an
     unregistered property can only flip. A browser without registration
     still paints each sky, only without the easing. Registered once per page
     (a second registration throws, as it does when this module reloads). */
  const GLOW_STOP_PROPERTIES = Array.from(
    { length: GLOW_STOPS },
    (_, i) => `--glow-${i}`,
  );
  const GLOW_CENTRE_PROPERTIES: Record<keyof GlowCentre, string> = {
    x: "--glow-x",
    y: "--glow-y",
    reach: "--glow-reach",
  };
  const GLOW_CENTRE_KEYS = ["x", "y", "reach"] as const;

  if (typeof CSS !== "undefined" && "registerProperty" in CSS) {
    const register = (name: string, syntax: string, initialValue: string) => {
      try {
        CSS.registerProperty({ name, syntax, inherits: false, initialValue });
      } catch {
        /* Already registered. */
      }
    };
    for (const name of GLOW_STOP_PROPERTIES) register(name, "<color>", "#0000");
    for (const key of GLOW_CENTRE_KEYS) {
      register(GLOW_CENTRE_PROPERTIES[key], "<length-percentage>", "0%");
    }
  }
</script>

<script lang="ts">
  import type { HorizonCoordinates } from "@/lib/horizon-time";
  import {
    CLOUDS,
    DRIFT_FROM,
    DRIFT_TO,
    STARS,
    glowGradient,
    glowPercents,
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

  /* The paper's grain over the glow, which is painted from the properties
     above rather than from the sky's own values, so it eases: its colours
     from one sky's to the next, and its centre along the sun's way. */
  const GROUND_IMAGE = `url(${paperNoise.src}), ${glowGradient(
    GLOW_STOP_PROPERTIES.map((name) => `var(${name})`),
    {
      x: `var(${GLOW_CENTRE_PROPERTIES.x})`,
      y: `var(${GLOW_CENTRE_PROPERTIES.y})`,
      reach: `var(${GLOW_CENTRE_PROPERTIES.reach})`,
    },
  )}`;
  const GLOW_PROPERTIES = [
    ...GLOW_STOP_PROPERTIES,
    ...GLOW_CENTRE_KEYS.map((key) => GLOW_CENTRE_PROPERTIES[key]),
  ];

  const groundStyle = $derived.by(() => {
    if (!sky)
      return `background-color: ${GROUND}; background-image: url(${paperNoise.src})`;
    const centre = glowPercents(sky.glowCentre);
    return [
      `background-color: ${sky.color}`,
      `background-image: ${GROUND_IMAGE}`,
      ...sky.glow.map((stop, i) => `${GLOW_STOP_PROPERTIES[i]}: ${stop}`),
      ...GLOW_CENTRE_KEYS.map(
        (key) => `${GLOW_CENTRE_PROPERTIES[key]}: ${centre[key]}`,
      ),
      `transition-property: background-color, ${GLOW_PROPERTIES.join(", ")}`,
    ].join("; ");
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
  style:--stars={sky?.stars ?? 0}
  style:--drift-from="{DRIFT_FROM}vw"
  style:--drift-to="{DRIFT_TO}vw"
>
  <!-- Faded from one sky to the next, which never jumps (lib/sky.ts), but
       redrawn when the sky first appears: a fresh element has nothing to
       transition from, so it lands on the sky outright rather than fading
       in from the page's plain ground. -->
  {#key sky === null}
    <div class="ground" style={groundStyle}></div>
  {/key}
  <!-- Behind the clouds, as stars are. The outer element fades with the
       sky; the inner one twinkles, so neither's opacity overrides the
       other's. Each twinkle starts partway through, so they're out of step
       from the first frame. -->
  {#each STARS as star, i (i)}
    <div
      class="star"
      style:left="{star.left}%"
      style:top="{star.top}%"
      style:--size="{star.size}px"
      style:--brightness={star.brightness}
    >
      <div
        class="twinkle"
        style:--duration="{star.twinkle}s"
        style:--delay="{-star.twinkle * ((i * 0.37) % 1)}s"
      ></div>
    </div>
  {/each}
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
  .ground {
    position: absolute;
    inset: 0;
    background-repeat: repeat, no-repeat;
    /* Long enough that dragging the planner's slider through a twilight
       reads as the light changing, short enough to keep up with it. What
       eases is set with the glow's properties (`groundStyle`). */
    transition-property: background-color;
    transition-duration: 700ms;
    transition-timing-function: ease-out;
  }

  .star {
    position: absolute;
    width: var(--size);
    height: var(--size);
    opacity: calc(var(--brightness) * var(--stars));
    transition: opacity 700ms ease-out;
  }

  .twinkle {
    width: 100%;
    height: 100%;
    border-radius: 50%;
    background: #fffaf0;
    box-shadow: 0 0 calc(var(--size) * 2) #fffaf099;
    animation: twinkle var(--duration) ease-in-out var(--delay) infinite;
  }

  /* Dimming rather than winking out, and only now and then: most of each
     cycle the star holds steady. */
  @keyframes twinkle {
    0%,
    60%,
    100% {
      opacity: 1;
    }
    75% {
      opacity: 0.35;
    }
    85% {
      opacity: 0.8;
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
    .ground,
    .star,
    .cloud {
      transition: none;
    }
    .cloud {
      animation-play-state: paused;
    }
    /* Removed rather than paused, so every star holds at full brightness
       instead of whatever point of its twinkle it was frozen at. */
    .twinkle {
      animation: none;
    }
  }
</style>
