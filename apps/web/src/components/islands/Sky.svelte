<script lang="ts" module>
  import { GLOW_STOPS, type GlowCentre } from "../../lib/sky";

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
  import type { HorizonCoordinates } from "@horizon-time/core";
  import {
    CLOUDS,
    DRIFT_FROM,
    DRIFT_TO,
    SPARKLE_PATH,
    STARS,
    glowGradient,
    glowPercents,
    skyAt,
    starCount,
    type CloudImage,
  } from "../../lib/sky";
  import { GUESS_PROPERTIES } from "../../lib/sky-guess";
  import { STAND_IN_SKY } from "../../lib/page-sky.svelte";
  import cloud1 from "../../assets/sky/cloud-1.webp";
  import cloud3 from "../../assets/sky/cloud-3.webp";
  import paperNoise from "../../assets/sky/paper-noise.webp";

  /**
   * The page's backdrop: the sky over `place` at `at`, pinned behind
   * everything — the moment the page is about, not the viewer's clock, so the
   * planner's sky moves with the time being planned. With neither, the page
   * keeps its plain ground and shows no clouds — unless `standIn` says the
   * page will have a sky once it knows its moment, and the stand-in is drawn
   * until then (lib/page-sky), as a sky from the first paint that the page's
   * own then eases in over.
   *
   * The stand-in is drawn through the guess's custom properties (lib/sky-guess)
   * with its own values as their fallbacks: a live page's head guesses the
   * reader's sky from their clock and zone before the body is parsed, and
   * sets those on `<html>`, so the first paint is the guess, and the plain
   * day stand-in only where the guess never ran. The real sky's values are
   * written outright, so the ground transitions from whichever was drawn.
   */
  let {
    at,
    place,
    standIn = false,
  }: {
    at: Date | null;
    place: HorizonCoordinates | null;
    standIn?: boolean;
  } = $props();

  const IMAGES: Record<CloudImage, string> = {
    "cloud-1": cloud1.src,
    "cloud-3": cloud3.src,
  };

  const STAND_IN = skyAt(STAND_IN_SKY.at, STAND_IN_SKY.place);
  const guessing = $derived(!(at && place) && standIn);
  const sky = $derived(
    at && place ? skyAt(at, place) : guessing ? STAND_IN : null,
  );
  const scheme = $derived(sky?.scheme ?? null);

  /** A value as the stand-in's ground reads it: the guess's, where the head
      made one, else the stand-in's own. */
  const guessed = (property: string, fallback: string | number) =>
    guessing ? `var(${property}, ${fallback})` : String(fallback);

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
     does.

     The stand-in's scheme is the guess's, set by the page's head before the
     first paint (lib/sky-guess-inline), or the server's where the guess
     never ran; left as found, so hydrating never turns the page from the
     guess to plain day. Set only where there is none — the sky having come
     from a page with no sky, which cleared it. */
  let turns = 0;
  $effect(() => {
    const root = document.documentElement;
    if (!scheme) {
      delete root.dataset.scheme;
      return;
    }
    if (guessing) {
      root.dataset.scheme ??= scheme;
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
      `background-color: ${guessed(GUESS_PROPERTIES.color, sky.color)}`,
      `background-image: ${GROUND_IMAGE}`,
      ...sky.glow.map(
        (stop, i) =>
          `${GLOW_STOP_PROPERTIES[i]}: ${guessed(GUESS_PROPERTIES.glow(i), stop)}`,
      ),
      ...GLOW_CENTRE_KEYS.map(
        (key) =>
          `${GLOW_CENTRE_PROPERTIES[key]}: ${guessed(GUESS_PROPERTIES[key], centre[key])}`,
      ),
      `transition-property: background-color, ${GLOW_PROPERTIES.join(", ")}`,
    ].join("; ");
  });

  /* As many stars as the sky's area holds (lib/sky.ts), measured on the
     client: none on the server, which can't know the screen, and they fade
     in once counted rather than a guess being drawn and then redrawn. */
  let starsWidth = $state(0);
  let starsHeight = $state(0);
  const stars = $derived(STARS.slice(0, starCount(starsWidth, starsHeight)));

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
  style:--clouds={sky ? guessed(GUESS_PROPERTIES.clouds, sky.clouds) : 0}
  style:--stars={sky ? guessed(GUESS_PROPERTIES.stars, sky.stars) : 0}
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
  <!-- The stars as light added to the sky: drawn over black and screened
       onto the ground, where black adds nothing. Each cloud drifts through
       it as a black cover, in step with the cloud drawn over it, taking out
       the light of every star behind it — which the cloud itself, all but
       clear at night, could not hide. Over the large viewport, as the
       clouds' `vh` are, so a phone's toolbar sliding away neither moves the
       stars nor changes how many there are. Each star's outer element fades
       with the sky and the inner one twinkles, so neither's opacity
       overrides the other's; by day the twinkling stops. -->
  <div
    class="stars"
    class:starless={!sky?.stars}
    bind:clientWidth={starsWidth}
    bind:clientHeight={starsHeight}
  >
    {#each stars as star, i (i)}
      <div
        class="star"
        class:sparkle={star.sparkle}
        style:left="{star.left}%"
        style:top="{star.top}%"
        style:color={star.tint}
        style:--size="{star.size}px"
        style:--brightness={star.brightness}
      >
        <div
          class="twinkle"
          style:--duration="{star.twinkle}s"
          style:--delay="{-star.twinkle * star.phase}s"
        >
          {#if star.sparkle}
            <svg viewBox="-1 -1 2 2"><path d={SPARKLE_PATH} /></svg>
          {/if}
        </div>
      </div>
    {/each}
    {#each CLOUDS as cloud, i (i)}
      <img
        class="drift cover"
        src={IMAGES[cloud.image]}
        alt=""
        decoding="async"
        style:top="{cloud.top}vh"
        style:width="{cloud.width}vw"
        style:--duration="{cloud.duration}s"
        style:--delay="{-cloud.head}s"
      />
    {/each}
  </div>
  {#each CLOUDS as cloud, i (i)}
    <img
      {@attach checkLoad(i)}
      class="drift cloud"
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

  .stars {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100vh;
    background: #000;
    mix-blend-mode: screen;
  }

  /* A cloud's shape in black, at its full alpha rather than the cloud's
     opacity: a star behind its body is gone, one under its soft edge
     dimmed. */
  .cover {
    filter: brightness(0);
  }

  /* Centred on its place, and dimmed with the sky. */
  .star {
    position: absolute;
    width: var(--size);
    height: var(--size);
    margin: calc(var(--size) / -2) 0 0 calc(var(--size) / -2);
    opacity: calc(var(--brightness) * var(--stars));
    transition: opacity 700ms ease-out;
  }

  /* A star counted in after the sky appeared fades in, rather than popping
     in at its brightness. */
  @starting-style {
    .star {
      opacity: 0;
    }
  }

  /* A dot: a point of light with a soft halo, flickering. */
  .twinkle {
    width: 100%;
    height: 100%;
    border-radius: 50%;
    background: currentColor;
    box-shadow: 0 0 var(--size)
      color-mix(in srgb, currentColor 60%, transparent);
    animation: twinkle var(--duration) ease-in-out var(--delay) infinite;
  }

  /* A sparkle: its rays over a faint glow, flaring and shrinking. */
  .sparkle .twinkle {
    background: radial-gradient(
      circle closest-side,
      color-mix(in srgb, currentColor 40%, transparent),
      transparent
    );
    box-shadow: none;
    animation-name: sparkle;
  }

  .twinkle svg {
    display: block;
    width: 100%;
    height: 100%;
    fill: currentColor;
    filter: drop-shadow(0 0 1px currentColor);
  }

  .starless .twinkle {
    animation-play-state: paused;
  }

  /* Uneven, as a star's light is through moving air: it dims and recovers
     by different amounts at different times, never winking out. */
  @keyframes twinkle {
    0%,
    100% {
      opacity: 1;
    }
    18% {
      opacity: 0.5;
    }
    30% {
      opacity: 0.9;
    }
    52% {
      opacity: 0.65;
    }
    70% {
      opacity: 1;
    }
    84% {
      opacity: 0.4;
    }
  }

  /* As it dims, a sparkle's rays draw in and turn a little; as it
     brightens they flare past their length. */
  @keyframes sparkle {
    0%,
    100% {
      opacity: 1;
      transform: scale(1) rotate(0deg);
    }
    25% {
      opacity: 0.55;
      transform: scale(0.55) rotate(12deg);
    }
    45% {
      opacity: 0.95;
      transform: scale(1.1) rotate(-4deg);
    }
    70% {
      opacity: 0.7;
      transform: scale(0.75) rotate(6deg);
    }
  }

  /* A cloud, or its cover among the stars. Both are created in the same
     frame with the same timing, so each cover keeps exactly to its cloud. */
  .drift {
    position: absolute;
    left: 0;
    height: auto;
    will-change: transform;
    transform: translate3d(var(--drift-from), 0, 0);
    animation: cloud-drift var(--duration) linear var(--delay) infinite;
  }

  .cloud {
    opacity: 0;
    will-change: transform, opacity;
    transition: opacity 700ms ease-out;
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
    .drift {
      animation-play-state: paused;
    }
    /* Removed rather than paused, so every star holds at full brightness
       instead of whatever point of its twinkle it was frozen at. */
    .twinkle {
      animation: none;
    }
  }
</style>
