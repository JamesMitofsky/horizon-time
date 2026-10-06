<script lang="ts">
  import { ScatterChart } from "layerchart";
  import { scaleLog } from "d3-scale";

  // Multi-series scatter primitive. Each series carries its own {x,y} points and
  // a color; series are distinguished by color + legend (LayerChart's Points
  // draws circles only, so shape isn't used to encode the series).
  type Pt = { x: number; y: number };
  type Series = { key: string; label: string; color: string; data: Pt[] };

  let {
    series,
    xLabel,
    yLabel,
    xDomain,
    yDomain,
    logY = false,
    height = 360,
    ariaLabel = "",
  }: {
    series: Series[];
    xLabel?: string;
    yLabel?: string;
    xDomain?: [number, number];
    yDomain?: [number, number];
    logY?: boolean;
    height?: number | string;
    ariaLabel?: string;
  } = $props();

  const lcSeries = series.map((s) => ({
    key: s.key,
    label: s.label,
    color: s.color,
    data: s.data,
  }));
  // Chart-level data backs the shared scales/tooltip; per-series `data` drives
  // the points.
  const allPoints = series.flatMap((s) => s.data);
  const heightStyle = typeof height === "number" ? `${height}px` : height;
</script>

<div
  class="lc-wrap"
  role="img"
  aria-label={ariaLabel}
  style={`height:${heightStyle}`}
>
  <ScatterChart
    data={allPoints}
    x="x"
    y="y"
    yScale={logY ? scaleLog() : undefined}
    {xDomain}
    {yDomain}
    series={lcSeries}
    legend
    props={{
      xAxis: xLabel ? { label: xLabel } : undefined,
      yAxis: yLabel ? { label: yLabel } : undefined,
      points: { r: 4 },
    }}
  />
</div>

<style>
  .lc-wrap {
    width: 100%;
    color: #4b4b4b;
    color-scheme: light dark;
    font-size: 12px;
  }
  @media (prefers-color-scheme: dark) {
    .lc-wrap {
      color: #b5b5b5;
    }
  }
  /* Let the legend wrap inside the chart width instead of overflowing the
     card when there are many series. LayerChart centers the legend via
     `left: 50%; transform: translateX(-50%)` on an auto-width box, so its
     width shrinks to fit its unwrapped content *before* flex-wrap has a
     bounded box to wrap inside — max-width alone can't fix that. Stretching
     it to the chart's full width with `left`/`right` gives flex-wrap a
     definite width to wrap against instead. */
  .lc-wrap :global(.lc-legend-container[data-placement="bottom"]) {
    left: 0;
    right: 0;
    max-width: 100%;
    transform: translateY(11px);
  }
  .lc-wrap :global(.lc-legend-swatch-group) {
    flex-wrap: wrap;
    justify-content: center;
  }
</style>
