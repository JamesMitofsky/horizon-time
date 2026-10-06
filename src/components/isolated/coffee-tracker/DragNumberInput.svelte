<script lang="ts" module>
  // Lifted from the coffee tracker (apps/app/src/components/DragNumberInput.tsx)
  // and ported from React to Svelte 5. A number field you set by dragging across
  // a ruler rather than typing: the track fills, tick marks scale themselves to
  // the range, the value clicks through haptics as it crosses each gradation, and
  // a double-click drops to exact keyboard entry.
  //
  // What changed in the port, and why:
  //   - framer-motion's useMotionValue/useSpring/useTransform became Svelte's
  //     `Spring` (svelte/motion). The spring constants are NOT transferable —
  //     framer takes physical units (stiffness 700, damping 34, mass 0.5) while
  //     Svelte takes normalised 0–1 values, so these were retuned by feel to land
  //     in the same place: quick, barely-overshooting.
  //   - React's controlled `value` + `onChange` pair became a single `$bindable`
  //     prop, which is the idiomatic Svelte 5 equivalent. Left unbound it simply
  //     holds its own state, which is how the UX Playground renders it.
  //   - The label / headerTrailing / renderTypeEntry render props became snippets.
  //   - Haptics lost their native tier — see ./haptics.ts.
  //   - The track and fill take this site's --accent instead of the tracker's
  //     neutral greys, which had the tracker's roast palette behind them to read
  //     against; here a grey-on-grey bar was too quiet to show the value.
  // Everything else — the tick algebra, the hysteresis on the value's position,
  // the directional haptic walk — is the original logic.

  // "Nice" number for axis intervals — rounds x to 1 / 2 / 5 × 10ⁿ so ticks land on
  // human-readable values (10, 20, 50, 100…), which is what lets the scale convey
  // the range at a glance.
  function niceNum(x: number, round: boolean): number {
    const exp = Math.floor(Math.log10(x));
    const f = x / Math.pow(10, exp);
    const nf = round
      ? f < 1.5
        ? 1
        : f < 3
          ? 2
          : f < 7
            ? 5
            : 10
      : f <= 1
        ? 1
        : f <= 2
          ? 2
          : f <= 5
            ? 5
            : 10;
    return nf * Math.pow(10, exp);
  }

  // Few discrete values (e.g. brew ratio, 10–20 → 11 stops): skip the minor tier
  // entirely — every step is its own major tick, so the whole range is legible at
  // a glance and the value still locks to each one.
  const MAJOR_ONLY_MAX_STOPS = 20;

  // Tick density knob: roughly how many major ticks span the range. Higher = more
  // ticks (denser scale), lower = fewer. Spacing is then rounded to a "nice" value,
  // so the actual count lands near — not exactly on — this target.
  const TARGET_MAJOR_TICKS = 5;

  // Major + minor tick scale for the range. Majors are round, widely-spaced labels
  // of scale (~5 across the track); minors subdivide each major. These are visual
  // ruler marks only — snapping is to `step` — so minors are floored at `step` to
  // avoid drawing ticks finer than the value can ever land on.
  function tickScale(min: number, max: number, step: number) {
    const range = max - min;
    if (range <= 0) return { minorStep: step, majorStep: step };
    if (range / step <= MAJOR_ONLY_MAX_STOPS)
      return { minorStep: step, majorStep: step };
    const majorStep = niceNum(range / TARGET_MAJOR_TICKS, true);
    const lead = majorStep / Math.pow(10, Math.floor(Math.log10(majorStep)));
    const subdiv = lead === 2 ? 4 : 5; // 10→2, 20→5, 50→10, 100→20…
    let minorStep = majorStep / subdiv;
    if (minorStep < step) minorStep = step; // never snap finer than the field's step
    return { minorStep, majorStep };
  }

  // Round sub-subdivision of a minor tick for the tertiary tier: split each minor
  // into 5 (then 2) when that yields a whole step ≥1 (e.g. 100→20, 50→10, 5→1).
  // Returns undefined when the minor is already too fine to subdivide cleanly.
  function tertiaryFrom(minorStep: number): number | undefined {
    for (const d of [5, 2]) {
      const t = minorStep / d;
      if (Number.isInteger(t) && t >= 1 && t < minorStep) return t;
    }
    return undefined;
  }

  type TickLevel = "major" | "minor" | "tertiary";

  const isMultiple = (t: number, s: number) =>
    Math.abs(t / s - Math.round(t / s)) < 1e-6;

  // Tick positions as { frac: 0–1 along track, level }, stepping by `baseStep`
  // (the finest tier) from the first multiple at/above `min`. A tick is `major` on
  // a `majorStep` multiple, else `minor` on a `minorStep` multiple, else `tertiary`.
  function buildTicks(
    min: number,
    max: number,
    baseStep: number,
    minorStep: number,
    majorStep: number,
  ) {
    const ticks: { frac: number; level: TickLevel }[] = [];
    const range = max - min;
    if (range <= 0 || baseStep <= 0) return ticks;
    const first = Math.ceil(min / baseStep - 1e-9) * baseStep;
    for (let t = first; t <= max + 1e-9; t += baseStep) {
      const level: TickLevel = isMultiple(t, majorStep)
        ? "major"
        : isMultiple(t, minorStep)
          ? "minor"
          : "tertiary";
      ticks.push({ frac: (t - min) / range, level });
    }
    return ticks;
  }

  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import { untrack } from "svelte";
  import { Spring } from "svelte/motion";
  import KeyboardIcon from "phosphor-svelte/lib/KeyboardIcon";
  import FingerPointing from "./FingerPointing.svelte";
  import {
    tick as hapticTick,
    tickSequenceStart,
    tickSequenceEnd,
  } from "./haptics";

  interface Props {
    /** Bindable. Left unbound, the control simply owns its own value. */
    value?: number | undefined;
    min: number;
    max: number;
    step?: number;
    /** Override the auto-derived ruler spacing. Snap granularity stays `step`. */
    minorTickStep?: number;
    majorTickStep?: number;
    /** Adds a finest tier of marks subdividing each minor tick into round steps. */
    tertiaryTicks?: boolean;
    placeholder?: string;
    unit?: string;
    unitDisplay?: "stacked" | "after" | "before";
    /** Extra classes appended to the unit span (both layers) — per-instance tuning
     *  of the unit's spacing / emphasis / vertical offset without touching the default. */
    unitClass?: string;
    format?: (v: number) => string;
    required?: boolean;
    ariaLabel?: string;
    label?: Snippet;
    /** Rendered in the header after the label and Type button. */
    headerTrailing?: Snippet;
    /** When set, the control is inert and shows `disabledHint` instead of a value. */
    disabled?: boolean;
    disabledHint?: string;
    /** Shows the value + ruler but blocks editing (e.g. a derived, unlocked field). */
    readOnly?: boolean;
    /**
     * Replaces the default single-number editor shown in "Type" mode. Lets a consumer
     * supply a richer editor (e.g. grind's separate primary + secondary fields) while
     * the slider keeps owning the mode toggle and the "Type" button. `commit` applies
     * a value and returns to the slider; `cancel` returns without changing it.
     */
    typeEntry?: Snippet<
      [
        {
          value: number | undefined;
          commit: (next: number | undefined) => void;
          cancel: () => void;
        },
      ]
    >;
  }

  let {
    value = $bindable(),
    min,
    max,
    step = 1,
    minorTickStep,
    majorTickStep,
    tertiaryTicks,
    placeholder,
    unit,
    unitDisplay = "stacked",
    unitClass = "",
    format,
    required,
    ariaLabel,
    label,
    headerTrailing,
    disabled = false,
    disabledHint,
    readOnly = false,
    typeEntry,
  }: Props = $props();

  let mode = $state<"slider" | "input">("slider");
  let dragging = $state(false);
  let rawInput = $state("");
  let trackEl = $state<HTMLDivElement>();
  let inputEl = $state<HTMLInputElement>();
  let dragStart: { x: number; value: number } | null = null;

  const fillPct = $derived(
    value !== undefined ? clamp01((value - min) / (max - min)) : 0,
  );

  const scale = $derived.by(() => {
    const auto = tickScale(min, max, step);
    const minorStep = minorTickStep ?? auto.minorStep;
    return {
      minorStep,
      majorStep: majorTickStep ?? auto.majorStep,
      baseStep:
        (tertiaryTicks ? tertiaryFrom(minorStep) : undefined) ?? minorStep,
    };
  });

  const ticks = $derived(
    buildTicks(min, max, scale.baseStep, scale.minorStep, scale.majorStep),
  );

  // Drop the marks that land on min and max. The track's own ends already state
  // the range, so a tick there is a half-clipped hairline sitting on the rounded
  // corner — it reads as an edge artefact rather than a gradation. The epsilon is
  // because the fractions come out of float division and rarely hit exactly 0/1.
  const visibleTicks = $derived(
    ticks.filter(({ frac }) => frac > 1e-6 && frac < 1 - 1e-6),
  );

  // The spring drives the fill width on its own frame loop, so drag / keyboard /
  // programmatic value changes glide instead of snapping, and the bar eases
  // ("clicks") onto the snapped step when the drag ends. The clipped
  // light-text/tick layer reads the same spring so its edge stays glued to the
  // fill edge.
  const fill = Spring.of(() => fillPct, { stiffness: 0.32, damping: 0.72 });

  // Move the value out of the fill edge's intersection zone. Binary left/right
  // with a hysteresis band (0.45/0.55) to prevent oscillation near the midpoint.
  // React adjusted this during render off the previous fill; the Svelte
  // equivalent is an effect on `fillPct`. The previous position has to be read
  // through `untrack` — a plain read would make the effect depend on the state it
  // writes, and it would re-run itself forever.
  let textPos = $state<"left" | "right">("right");
  $effect(() => {
    const pct = fillPct;
    const curr = untrack(() => textPos);
    textPos =
      curr === "right"
        ? pct > 0.55
          ? "left"
          : "right"
        : pct < 0.45
          ? "right"
          : "left";
  });

  const textShiftPct = $derived(
    value === undefined ? 0 : textPos === "right" ? 15 : -15,
  );

  const displayText = $derived(
    value !== undefined
      ? format
        ? format(value)
        : String(value)
      : (placeholder ?? "–"),
  );

  // Lock to the nearest `step` — the field's granularity (e.g. one bean at 1g).
  function snap(raw: number): number {
    const stepped = Math.round(raw / step) * step;
    const clamped = Math.max(min, Math.min(max, stepped));
    return Number(clamped.toFixed(step < 1 ? 2 : 0));
  }

  function weightAt(v: number) {
    return isMultiple(v, scale.majorStep)
      ? "heavy"
      : isMultiple(v, scale.minorStep)
        ? "medium"
        : "light";
  }

  // Haptics: fire a click for every selectable `step` the value sweeps past — so a
  // wide-range field with many points clicks many times, a short one only a few.
  // Each click's strength scales to that point's tier: a labelled major mark thuds
  // hardest, a minor mark a notch softer, a plain in-between step lightest. A fast
  // drag can jump several steps at once, so we emit one per step crossed.
  //
  // Walk step indices in the direction of travel, from the step after the origin
  // through the destination inclusive. Doing it directionally (rather than over a
  // min/max interval) is what makes the step you LAND on always buzz at its own
  // tier — otherwise descending past a primary mis-attributes its heavy click to
  // the minor step just above, so dragging down never thuds.
  function fireTickHaptics(from: number, to: number) {
    const fromK = Math.round(from / step);
    const toK = Math.round(to / step);
    if (fromK === toK) return;
    const dir = toK > fromK ? 1 : -1;
    for (let k = fromK + dir; ; k += dir) {
      hapticTick(weightAt(k * step));
      if (k === toK) break;
    }
  }

  // Route user-driven value changes through here so each crossing buzzes.
  // `lastValue` tracks the last emitted value; parent-driven updates sync via the
  // effect below and never fire a tick.
  let lastValue: number | undefined = value;
  $effect(() => {
    lastValue = value;
  });

  function emit(next: number | undefined) {
    if (typeof next === "number" && typeof lastValue === "number") {
      fireTickHaptics(lastValue, next);
    }
    lastValue = next;
    value = next;
  }

  function handlePointerDown(e: PointerEvent) {
    const el = e.currentTarget as HTMLDivElement;
    el.setPointerCapture(e.pointerId);
    dragging = true;
    tickSequenceStart(); // prime the selection generator for the whole drag
    let startValue = value ?? min;
    if (value === undefined) {
      const rect = el.getBoundingClientRect();
      startValue = snap(
        min + clamp01((e.clientX - rect.left) / rect.width) * (max - min),
      );
      emit(startValue);
      // emit can't diff against a prior value here (there was none), so click the
      // initial placement explicitly — it's a settle point like any other.
      hapticTick(weightAt(startValue));
    }
    dragStart = { x: e.clientX, value: startValue };
  }

  function handlePointerMove(e: PointerEvent) {
    if (!dragging || !trackEl || !dragStart) return;
    const rect = trackEl.getBoundingClientRect();
    const valueDelta = ((e.clientX - dragStart.x) / rect.width) * (max - min);
    emit(snap(dragStart.value + valueDelta));
  }

  function handlePointerUp(e: PointerEvent) {
    const el = e.currentTarget as HTMLDivElement;
    if (el.hasPointerCapture(e.pointerId))
      el.releasePointerCapture(e.pointerId);
    dragging = false;
    dragStart = null;
    tickSequenceEnd(); // release the primed selection generator
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      emit(snap((value ?? min) + step));
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      emit(snap((value ?? min) - step));
    }
  }

  function switchToInput() {
    rawInput = value !== undefined ? String(value) : "";
    mode = "input";
  }

  $effect(() => {
    if (mode === "input") inputEl?.focus();
  });

  function commitInput() {
    const trimmed = rawInput.trim();
    if (trimmed === "") {
      value = undefined;
    } else {
      const parsed = parseFloat(trimmed);
      if (!isNaN(parsed)) {
        const stepped = Math.round(parsed / step) * step;
        value = Number(stepped.toFixed(step < 1 ? 2 : 0));
      }
    }
    mode = "slider";
  }

  const tickClass: Record<TickLevel, string> = {
    major: "h-3 bg-foreground/35",
    minor: "h-1.5 bg-foreground/15",
    tertiary: "h-1 bg-foreground/[0.08]",
  };
  // The clipped layer sits on the filled part of the track, so its marks need to
  // read against the fill rather than the empty track.
  const tickClassOnFill: Record<TickLevel, string> = {
    major: "h-3 bg-foreground/70",
    minor: "h-1.5 bg-foreground/35",
    tertiary: "h-1 bg-foreground/20",
  };
</script>

{#snippet ruler(classes: Record<TickLevel, string>)}
  {#each visibleTicks as { frac, level } (frac)}
    <span
      class="absolute bottom-1.5 w-px -translate-x-1/2 {classes[level]}"
      style="left: {frac * 100}%"
    ></span>
  {/each}
{/snippet}

{#snippet valueContent(
  showUnit: boolean,
  numberClass: string,
  unitClasses: string,
)}
  {#if unitDisplay === "stacked"}
    <span class={numberClass}>{displayText}</span>
    {#if unit && showUnit}<span class={unitClasses}>{unit}</span>{/if}
  {:else}
    <div class="flex items-center gap-0.5">
      {#if unitDisplay === "before" && unit && showUnit}<span
          class={unitClasses}>{unit}</span
        >{/if}
      <span class={numberClass}>{displayText}</span>
      {#if unitDisplay === "after" && unit && showUnit}<span class={unitClasses}
          >{unit}</span
        >{/if}
    </div>
  {/if}
{/snippet}

{#snippet header()}
  <div
    class="mb-1 flex items-center gap-1.5 text-sm font-medium text-muted-foreground"
  >
    {@render label?.()}
    {#if !disabled}
      <!-- Type stays available even when readOnly (a derived/unlocked field): the
           ruler can't be dragged, but exact entry is still allowed. -->
      <button
        type="button"
        onclick={switchToInput}
        class="flex items-center gap-1 text-xs font-normal text-muted-foreground hover:text-foreground"
      >
        <KeyboardIcon size={12} /> Type
      </button>
    {/if}
    {@render headerTrailing?.()}
  </div>
{/snippet}

<div class="flex flex-col items-stretch">
  {@render header()}

  {#if disabled}
    <div
      aria-label={ariaLabel}
      aria-disabled="true"
      class="flex h-12 w-full items-center justify-center rounded-xs bg-muted text-sm text-muted-foreground opacity-60 select-none"
    >
      {disabledHint ?? "Unavailable"}
    </div>
  {:else if mode === "input"}
    <div class="flex h-12 flex-col items-stretch">
      {#if typeEntry}
        {@render typeEntry({
          value,
          commit: (next) => {
            value = next;
            mode = "slider";
          },
          cancel: () => (mode = "slider"),
        })}
      {:else}
        <input
          bind:this={inputEl}
          type="number"
          inputmode="decimal"
          value={rawInput}
          oninput={(e) => (rawInput = e.currentTarget.value)}
          onblur={commitInput}
          onkeydown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commitInput();
            }
            if (e.key === "Escape") {
              e.preventDefault();
              mode = "slider";
            }
          }}
          {step}
          {placeholder}
          {required}
          aria-label={ariaLabel}
          class="h-full w-full rounded-xs border border-border bg-transparent px-3 text-center text-2xl font-semibold tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-foreground/15 focus-visible:ring-inset"
        />
      {/if}
    </div>
  {:else}
    <div
      bind:this={trackEl}
      role="slider"
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-readonly={readOnly || undefined}
      tabindex={readOnly ? -1 : 0}
      onpointerdown={readOnly ? undefined : handlePointerDown}
      onpointermove={readOnly ? undefined : handlePointerMove}
      onpointerup={readOnly ? undefined : handlePointerUp}
      onpointercancel={readOnly ? undefined : handlePointerUp}
      ondblclick={readOnly ? undefined : switchToInput}
      onkeydown={readOnly ? undefined : handleKeyDown}
      class="relative h-12 w-full touch-none overflow-hidden rounded-lg bg-accent/10 select-none {readOnly
        ? 'cursor-default opacity-70'
        : 'cursor-ew-resize'}"
      style="touch-action: none"
    >
      <!-- Track and fill are the same accent hue at two strengths, so the colour
           reads as one scale being filled rather than two materials meeting: the
           track is that hue at a tint you'd call a very light blue, and the fill
           is the same hue over it. Both stay at low alpha so the ticks and the
           number clipped over them (below) keep the foreground's contrast. -->
      <div
        class="absolute top-0 bottom-0 left-0 bg-accent/25"
        style="width: {clamp01(fill.current) * 100}%"
      ></div>

      <!-- Ruler ticks on the unfilled track — hairlines anchored to the bottom so
           they read as a scale without crowding the centred value. Major ticks
           (round values) are taller and darker; minors subdivide them. -->
      <div aria-hidden="true" class="pointer-events-none absolute inset-0">
        {@render ruler(tickClass)}
      </div>

      <div class="pointer-events-none absolute inset-0">
        <div
          class="flex h-full flex-col items-center justify-center transition-transform duration-300 ease-out"
          style="transform: translateX({textShiftPct}%)"
        >
          {#if value === undefined}
            <FingerPointing
              class="rotate-90 text-muted-foreground opacity-30"
              size={42}
            />
          {:else}
            {@render valueContent(
              true,
              "text-2xl font-semibold tabular-nums text-foreground",
              `text-xs text-muted-foreground ${unitClass}`,
            )}
          {/if}
        </div>
      </div>

      <!-- Same content again, clipped to the fill. Gives the marks and the number
           a second, brighter rendering wherever the bar has passed them. -->
      <div
        aria-hidden="true"
        class="pointer-events-none absolute inset-0"
        style="clip-path: inset(0 {(1 - clamp01(fill.current)) * 100}% 0 0)"
      >
        {@render ruler(tickClassOnFill)}
        <div
          class="flex h-full flex-col items-center justify-center transition-transform duration-300 ease-out"
          style="transform: translateX({textShiftPct}%)"
        >
          {@render valueContent(
            value !== undefined,
            "text-2xl font-semibold tabular-nums text-foreground",
            `text-xs text-foreground opacity-80 ${unitClass}`,
          )}
        </div>
      </div>
    </div>
  {/if}
</div>
