<script lang="ts">
  import { BarChart, Bar } from "layerchart";

  // The single bar-chart primitive for the blog. Wraps LayerChart's high-level
  // BarChart with a compact, serializable prop API (plain data + config) so it
  // can be driven straight from Astro islands / MDX. Colors, dark mode, value
  // labels, legend, and tooltip are handled here.
  type Row = Record<string, string | number>;
  type Series = { key: string; label: string; color: string };

  let {
    data,
    x,
    series,
    layout = "group",
    yMax,
    yLabel,
    xRotate = 0,
    labels = false,
    labelSuffix = "",
    legend,
    fade = false,
    height = 360,
    ariaLabel = "",
  }: {
    data: Row[];
    /** Category key on each row (the primary/band axis). */
    x: string;
    series: Series[];
    layout?: "group" | "stack" | "single";
    /** Fixes the value-axis max (min stays 0). */
    yMax?: number;
    yLabel?: string;
    /** Rotate x-axis tick labels by N degrees (for long category names). */
    xRotate?: number;
    /** Show the value on top of each bar. */
    labels?: boolean;
    labelSuffix?: string;
    /** Defaults to true when there's more than one series. */
    legend?: boolean;
    /** Fade bars whose value is below `yMax` (partial-credit emphasis). */
    fade?: boolean;
    height?: number | string;
    ariaLabel?: string;
  } = $props();

  const seriesLayout =
    layout === "stack" ? "stack" : layout === "single" ? "overlap" : "group";
  const showLegend = legend ?? series.length > 1;
  const lcSeries = series.map((s) => ({
    key: s.key,
    label: s.label,
    value: s.key,
    color: s.color,
  }));
  const yDomain = yMax != null ? [0, yMax] : undefined;
  const heightStyle = typeof height === "number" ? `${height}px` : height;
  const labelFormat = (v: unknown) => `${v}${labelSuffix}`;
</script>

<!--
  Colors flow through `currentColor`: LayerChart's axis/grid/label styles fall
  back to `currentColor` when `--color-surface-content` is unset, so setting the
  container `color` (per light/dark) themes the whole chart. `color-scheme`
  drives the `light-dark()` label halos.
-->
{#snippet fadeMarks({ context }: { context: any })}
  {#each context.series.visibleSeries as s (s.key)}
    {#each data as d (d[x])}
      <Bar
        data={d}
        seriesKey={s.key}
        x1={seriesLayout === "group" ? () => s.value ?? s.key : undefined}
        fill={s.color}
        fillOpacity={Number(d[s.key]) < (yMax ?? Infinity) ? 0.4 : 1}
        rounded="edge"
        radius={4}
      />
    {/each}
  {/each}
{/snippet}

<div
  class="lc-wrap"
  role="img"
  aria-label={ariaLabel}
  style={`height:${heightStyle}`}
>
  <BarChart
    {data}
    {x}
    series={lcSeries}
    {seriesLayout}
    {yDomain}
    legend={showLegend}
    labels={labels ? { placement: "outside", format: labelFormat } : false}
    marks={fade ? fadeMarks : undefined}
    props={{
      yAxis: yLabel ? { label: yLabel } : undefined,
      xAxis: xRotate ? { tickLabelProps: { rotate: xRotate } } : undefined,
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
