<script lang="ts">
  import type { HorizonPair } from "../../lib/horizon-pair";

  /**
   * Where the sun is in someone's day: the horizon as a line through the
   * sun's circuit, and the sun on it, filled while up and hollow once down,
   * rising on the left as the site's skies have it. Drawn in the current
   * colour, on a card's sky (HomeBaseCard.svelte) or a call's tile frame
   * (apps/call's Tile.svelte). Relative imports, not `@/`, since the call
   * builds it too.
   */
  const {
    pair,
    now,
    ground,
    class: className = "",
  }: {
    pair: HorizonPair;
    now: Date;
    /** The sky behind it, which fills the sun once it's down. */
    ground: string;
    class?: string;
  } = $props();

  /** Where the sun is on its circuit, as an angle on a circle cut by the
      horizon, east on the left as the sky has it: up from the east (π)
      over to the west (0) through the day, on under the horizon back to the
      east (−π) through the night. Each phase fills its half, whatever its
      length, so noon is always at the top and midnight at the bottom.
      Counted between the two crossings bracketing now, the reading's and the
      flipside's, the earlier of which names the phase. */
  const position = $derived.by(() => {
    const { reading, flipside } = pair;
    const [since, until] =
      reading.crossing < flipside.crossing
        ? [reading, flipside]
        : [flipside, reading];
    const start = since.crossing.getTime();
    const through =
      (now.getTime() - start) / (until.crossing.getTime() - start);
    const up = since.crossingKind === "sunrise";
    return { angle: up ? Math.PI * (1 - through) : -Math.PI * through, up };
  });
</script>

<svg viewBox="-12 -12 24 24" class={className} aria-hidden="true">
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
    fill={position.up ? "currentColor" : ground}
    stroke="currentColor"
    stroke-width="1.25"
  />
</svg>
