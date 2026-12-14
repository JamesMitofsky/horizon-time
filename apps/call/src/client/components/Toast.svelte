<!-- A toast: a small card that slides in from the right and goes the same
     way, dismissed by its close button, by a swipe to the right, or, given
     `timeout`, by itself, though never while the pointer is over it or
     dragging it: one that runs out then goes when the pointer leaves. -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cubicOut } from "svelte/easing";
  import { fly } from "svelte/transition";
  import { X } from "@lucide/svelte";

  let {
    tone = "paper",
    timeout,
    motion = 1,
    ondismiss,
    children,
    ...rest
  }: {
    tone?: "paper" | "error";
    /** Milliseconds until it dismisses itself; never without. */
    timeout?: number;
    /** 0 for no motion. */
    motion?: number;
    ondismiss: () => void;
    children: Snippet;
  } & Omit<HTMLAttributes<HTMLDivElement>, "children"> = $props();

  /** How far right a swipe must go to dismiss, unless it's flicked. */
  const SWIPE_PX = 64;
  /** A release faster than this, rightwards, dismisses however short. */
  const FLICK_PX_PER_MS = 0.5;

  let hovered = $state(false);
  let expired = $state(false);
  let dx = $state(0);
  let drag: {
    id: number;
    x: number;
    lastX: number;
    lastT: number;
    v: number;
  } | null = $state(null);

  $effect(() => {
    if (timeout === undefined) return;
    const timer = setTimeout(() => (expired = true), timeout);
    return () => clearTimeout(timer);
  });
  // Run out, and nothing holding it.
  $effect(() => {
    if (expired && !hovered && !drag) dismiss();
  });

  // Once: on its way out it can still be hovered, swiped or clicked.
  let dismissed = false;
  function dismiss() {
    if (dismissed) return;
    dismissed = true;
    ondismiss();
  }

  function down(e: PointerEvent) {
    if (e.button !== 0 || (e.target as Element).closest("button")) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = {
      id: e.pointerId,
      x: e.clientX,
      lastX: e.clientX,
      lastT: e.timeStamp,
      v: 0,
    };
  }

  function move(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return;
    const dt = e.timeStamp - drag.lastT;
    if (dt > 0) drag.v = (e.clientX - drag.lastX) / dt;
    drag.lastX = e.clientX;
    drag.lastT = e.timeStamp;
    // Rightwards freely; leftwards only a little, against resistance.
    const d = e.clientX - drag.x;
    dx = d >= 0 ? d : -Math.sqrt(-d) * 2;
  }

  function up(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return;
    const flicked = drag.v > FLICK_PX_PER_MS && dx > 0;
    drag = null;
    if (dx > SWIPE_PX || flicked) dismiss();
    else dx = 0;
  }
</script>

<div
  {...rest}
  class={[
    "pointer-events-auto flex max-w-80 touch-pan-y items-start gap-2 rounded-xl py-2 pr-1.5 pl-3 text-sm shadow-lg select-none",
    tone === "error" ? "bg-red-600 text-white" : "paper text-ink",
    !drag && "transition-transform duration-200 ease-out",
  ]}
  style:transform={dx ? `translateX(${dx}px)` : undefined}
  style:opacity={dx > 0 ? Math.max(0.2, 1 - dx / 240) : undefined}
  onpointerenter={() => (hovered = true)}
  onpointerleave={() => (hovered = false)}
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  onpointercancel={up}
  in:fly={{ x: 24, duration: 250 * motion, easing: cubicOut }}
  out:fly={{ x: 24, duration: 150 * motion }}
>
  <span class="min-w-0 cursor-default">{@render children()}</span>
  <button
    class={[
      "-my-0.5 grid size-6 flex-none place-items-center rounded-lg",
      tone === "error" ? "hover:bg-white/15" : "hover:bg-ink/[0.08]",
    ]}
    aria-label="Dismiss"
    onclick={dismiss}
  >
    <X size={14} />
  </button>
</div>
