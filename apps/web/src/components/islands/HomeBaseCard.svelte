<script lang="ts">
  import type { HorizonCoordinates } from "@horizon-time/core";
  import { horizonPair, type HorizonPair } from "@/lib/horizon-pair";
  import {
    CLOUDS,
    DRIFT_FROM,
    DRIFT_TO,
    SPARKLE_PATH,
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
   * One person on the home-base page: Horizon Time now where they are, under
   * the sky over them now. The sky is the site's (lib/sky.ts), as the page
   * backdrop (Sky.svelte) and the shared moment's preview image paint it —
   * the glow round the sun's place, east on the left and the horizon along
   * the bottom, the clouds drifting across it and the stars by night — but
   * held in the card rather than fixed behind the page, and setting only the
   * card's own scheme, since the six of them each have their own.
   */
  const {
    name,
    place,
    now,
    index,
    scrubbing = false,
  }: {
    name: string;
    place: HorizonCoordinates;
    now: Date;
    /** The card's place in the list, which picks its stars and how far
        along its clouds are, so no two cards show the same sky. */
    index: number;
    /** Whether the page's scrubber is being dragged, when the sky follows it
        at once rather than easing after it, which would leave it trailing
        the readings. */
    scrubbing?: boolean;
  } = $props();

  const IMAGES: Record<CloudImage, string> = {
    "cloud-1": cloud1.src,
    "cloud-3": cloud3.src,
  };

  /** Where the card's words sit, left of the middle, so its scheme is read
      from the sky behind them, as the preview image's is. */
  const TEXT_FOCUS = { x: 0.3, y: 0.55 };

  /** Where the name and the sun's circuit sit, along the card's top: through
      a twilight its sky can call for the other scheme from the reading's,
      as the preview image's corner can (lib/horizon-moment-image.ts). */
  const HEAD_FOCUS = { x: 0.5, y: 0.12 };

  /** How many stars fill a card's sky. A card is far smaller than a screen,
      so it takes more than its area alone would (lib/sky's `starCount`), or
      a night would show three. */
  const CARD_STAR_COUNT = 26;

  /** A run of the page's stars, a different one for each card: any run of
      them is spread evenly, since they are placed along a Halton sequence
      (lib/sky.ts). */
  const stars = $derived(
    Array.from(
      { length: CARD_STAR_COUNT },
      (_, i) => STARS[(index * 17 + i) % STARS.length],
    ),
  );

  /** How many seconds further along its drift each cloud is than on the card
      before it. */
  const CLOUD_STAGGER = 137;

  /** Cloud widths are the page's, as fractions of a screen; on a card that
      small, they are drawn larger, or they read as specks. */
  const CLOUD_SCALE = 1.6;

  const sky = $derived(skyAt(now, place, TEXT_FOCUS));
  const headScheme = $derived(skyAt(now, place, HEAD_FOCUS).scheme);
  const pair = $derived(horizonPair(now, place));

  const ground = $derived(
    `background-color: ${sky.color}; background-image: url(${paperNoise.src}), ${glowGradient(
      sky.glow,
      glowPercents(sky.glowCentre),
    )}`,
  );

  /** The sun's place on the card, as percentages: the glow's centre, which
      lies below the bottom edge once the sun is down. */
  const sun = $derived({
    left: sky.glowCentre.x * 100,
    top: sky.glowCentre.y * 100,
  });

  /** Where the sun is on its circuit, as an angle on a circle cut by the
      horizon, east on the left as the sky has it: up from the east (π)
      over to the west (0) through the day, on under the horizon back to the
      east (−π) through the night. Each phase fills its half, whatever its
      length, so noon is always at the top and midnight at the bottom.
      Counted between the two crossings bracketing now, the reading's and the
      flipside's, the earlier of which names the phase. */
  function circuit({ reading, flipside }: HorizonPair) {
    const [since, until] =
      reading.crossing < flipside.crossing
        ? [reading, flipside]
        : [flipside, reading];
    const start = since.crossing.getTime();
    const through =
      (now.getTime() - start) / (until.crossing.getTime() - start);
    const up = since.crossingKind === "sunrise";
    return { angle: up ? Math.PI * (1 - through) : -Math.PI * through, up };
  }

  const position = $derived(pair && circuit(pair));
</script>

<article
  class="card relative isolate flex aspect-[2/1] flex-col justify-between overflow-hidden p-5 text-ink shadow-[0_18px_50px_-18px_rgb(30_20_10/0.45),0_2px_6px_rgb(30_20_10/0.08)] ring-1 ring-black/5 sm:aspect-[3/2] sm:p-6"
  class:scrubbing
  data-scheme={sky.scheme}
>
  <!-- The sky, clipped to the card's rounded corners by its own clip-path
       rather than only by the card's overflow: WebKit clips layers it
       composites apart (the stars' blend, the drifting clouds) to the card's
       rectangle and not its corners, which left the stars' black ground
       showing there. Inside the card, so its shadow and ring aren't cut. -->
  <div class="sky absolute inset-0 -z-10">
    <div class="ground absolute inset-0" style={ground}></div>

    <!-- The stars as light screened onto the ground, each cloud taking out the
         stars behind it, as on the page (Sky.svelte). -->
    <div
      class="stars absolute inset-0"
      style:--stars={sky.stars}
      style:--drift-from="{DRIFT_FROM}cqw"
      style:--drift-to="{DRIFT_TO}cqw"
    >
      {#each stars as star, i (i)}
        <div
          class="star"
          style:left="{star.left}%"
          style:top="{star.top}%"
          style:color={star.tint}
          style:--size="{star.size * (star.sparkle ? 0.7 : 1)}px"
          style:--brightness={star.brightness}
        >
          <div
            class="twinkle"
            class:sparkle={star.sparkle}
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
          style:top="{cloud.top}%"
          style:width="{cloud.width * CLOUD_SCALE}cqw"
          style:--duration="{cloud.duration}s"
          style:--delay="{-(cloud.head + index * CLOUD_STAGGER)}s"
        />
      {/each}
    </div>

    <!-- The sun itself, where the glow is centred: in the sky by day, and by
         night below the card's foot, where only its halo still reaches in
         through twilight. -->
    <div
      class="sun absolute"
      style:left="{sun.left}%"
      style:top="{sun.top}%"
    ></div>

    {#each CLOUDS as cloud, i (i)}
      <img
        class="drift cloud absolute"
        src={IMAGES[cloud.image]}
        alt=""
        style:top="{cloud.top}%"
        style:width="{cloud.width * CLOUD_SCALE}cqw"
        style:opacity={cloud.opacity * sky.clouds}
        style:--drift-from="{DRIFT_FROM}cqw"
        style:--drift-to="{DRIFT_TO}cqw"
        style:--duration="{cloud.duration}s"
        style:--delay="{-(cloud.head + index * CLOUD_STAGGER)}s"
      />
    {/each}
  </div>

  <div
    class="flex items-start justify-between gap-4 text-ink"
    data-scheme={headScheme}
  >
    <h2 class="font-mulish text-[0.95rem] font-bold tracking-wide text-muted">
      {name}
    </h2>
    {#if position}
      <!-- Where the sun is in their day: the horizon as a line through the
           sun's circuit, and the sun on it, filled while up and hollow once
           down. Rising on the left, as the sky behind it does. -->
      <svg viewBox="-12 -12 24 24" class="size-6 shrink-0 text-ink">
        <path
          d="M8 0A8 8 0 0 0-8 0"
          fill="none"
          stroke="currentColor"
          stroke-opacity="0.35"
          stroke-width="1.25"
        />
        <path
          d="M-8 0A8 8 0 0 0 8 0"
          fill="none"
          stroke="currentColor"
          stroke-opacity="0.15"
          stroke-width="1.25"
          stroke-dasharray="1.5 2"
        />
        <line
          x1="-11.5"
          x2="11.5"
          stroke="currentColor"
          stroke-opacity="0.5"
          stroke-width="1.25"
          stroke-linecap="round"
        />
        <circle
          cx={8 * Math.cos(position.angle)}
          cy={-8 * Math.sin(position.angle)}
          r="2.6"
          fill={position.up ? "currentColor" : sky.color}
          stroke="currentColor"
          stroke-width="1.25"
        />
      </svg>
    {/if}
  </div>

  {#if pair}
    <div class="flex flex-col gap-1">
      <p
        class="font-bitter text-4xl font-semibold tracking-tight tabular-nums sm:text-[2.6rem] sm:leading-none"
      >
        <time datetime={pair.reading.duration}>{pair.reading.display}</time>
        <span class="text-muted">{pair.reading.label}</span>
      </p>
      <p
        class="font-bitter text-lg font-semibold tracking-tight text-muted tabular-nums"
      >
        <time datetime={pair.flipside.duration}>{pair.flipside.display}</time>
        {pair.flipside.label}
      </p>
    </div>
  {:else}
    <p class="font-bitter text-4xl font-semibold">—</p>
  {/if}
</article>

<style>
  /* Sized by its own box, so the clouds' widths and drift are the card's. */
  .card {
    --radius: 1.75rem;
    container-type: size;
    border-radius: var(--radius);
  }

  .sky {
    clip-path: inset(0 round var(--radius));
  }

  /* The card's text in its own sky's scheme, and its top row's in that
     part of the sky's, from the same tokens the page's
     dark scheme sets on the root (global.css). */
  [data-scheme="dark"] {
    --ink: 0 0% 100%;
    --muted-alpha: 0.66;
  }
  [data-scheme="light"] {
    --ink: 0 0% 0%;
    --muted-alpha: 0.55;
  }

  .ground {
    background-repeat: repeat, no-repeat;
    transition: background-color 700ms ease-out;
  }

  .stars {
    background: #000;
    mix-blend-mode: screen;
  }

  .star {
    position: absolute;
    width: var(--size);
    height: var(--size);
    margin: calc(var(--size) / -2) 0 0 calc(var(--size) / -2);
    opacity: calc(var(--brightness) * var(--stars));
    transition: opacity 700ms ease-out;
  }

  .twinkle {
    width: 100%;
    height: 100%;
    border-radius: 50%;
    background: currentColor;
    box-shadow: 0 0 var(--size)
      color-mix(in srgb, currentColor 60%, transparent);
    animation: twinkle var(--duration) ease-in-out var(--delay) infinite;
  }

  .twinkle.sparkle {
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

  .sun {
    width: 2.6rem;
    height: 2.6rem;
    margin: -1.3rem 0 0 -1.3rem;
    border-radius: 50%;
    background: radial-gradient(
      circle closest-side,
      #fffdf6 0 42%,
      rgb(255 244 214 / 0.55) 55%,
      rgb(255 236 196 / 0) 100%
    );
    box-shadow: 0 0 4rem 1.5rem rgb(255 238 200 / 0.35);
    transition:
      left 700ms ease-out,
      top 700ms ease-out;
  }

  .cover {
    filter: brightness(0);
  }

  .drift {
    position: absolute;
    left: 0;
    height: auto;
    pointer-events: none;
    will-change: transform;
    transform: translate3d(var(--drift-from), 0, 0);
    animation: cloud-drift var(--duration) linear var(--delay) infinite;
  }

  .cloud {
    transition: opacity 700ms ease-out;
  }

  .scrubbing :is(.ground, .star, .sun, .cloud) {
    transition-duration: 0ms;
  }

  /* The page's own (Sky.svelte), uneven as a star's light is. */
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

  @keyframes cloud-drift {
    from {
      transform: translate3d(var(--drift-from), 0, 0);
    }
    to {
      transform: translate3d(var(--drift-to), 0, 0);
    }
  }
</style>
