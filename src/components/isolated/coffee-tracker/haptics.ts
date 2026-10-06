// Lifted from the coffee tracker (apps/app/src/lib/haptics.ts), minus its native
// layer. There, the primary target is an iOS build, where `navigator.vibrate`
// does not exist — Safari never implemented the Vibration API — so the real
// Taptic Engine is driven through Capacitor, and the web path below is only the
// dev-loop fallback. On this site there is no native bundle, so the fallback is
// all that survives: it works on Android browsers and no-ops on iOS Safari.
//
// The tiered API is the interesting part and is kept intact: a ruler tick's
// strength scales with the gradation it crosses, so dragging past a labelled
// major mark thuds harder than slipping past a minor one.

export type TickWeight = "light" | "medium" | "heavy";

const TICK_VIBRATE_MS: Record<TickWeight, number> = {
  light: 8,
  medium: 16,
  heavy: 28,
};

export function tick(weight: TickWeight = "light"): void {
  if (typeof navigator === "undefined") return;
  navigator.vibrate?.(TICK_VIBRATE_MS[weight]);
}

// On iOS these bracket the gesture so the selection generator stays primed for
// the whole drag. With no native layer there is nothing to prime, so they are
// kept as no-ops to preserve the call sites and the shape of the original API.
export function tickSequenceStart(): void {}
export function tickSequenceEnd(): void {}
