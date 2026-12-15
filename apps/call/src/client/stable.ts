import type { Place } from "../shared/protocol.ts";

/**
 * `compute`, wrapped to hand back the value it gave last for as long as each
 * new one is `equal` to it. A `$derived.by` of the wrapper then changes only
 * when the value does, since Svelte compares a derived's values by identity:
 * a derived that copies part of a store replaced on every change otherwise
 * passes on a fresh, equal copy each time, and everything reading it runs
 * again for nothing.
 */
export function keepWhileEqual<T>(
  compute: () => T,
  equal: (a: T, b: T) => boolean,
): () => T {
  let last: { value: T } | null = null;
  return () => {
    const value = compute();
    if (last && equal(last.value, value)) return last.value;
    last = { value };
    return value;
  };
}

/** Whether two lists name the same places in the same order: what the
 * call's clock reads of the roster, so a snapshot that changes anything
 * else (a speaker, a mic, a quality) leaves it alone. The city is left
 * out, since it names the place and the sun doesn't read it. */
export function samePlaces(a: readonly Place[], b: readonly Place[]): boolean {
  return (
    a.length === b.length &&
    a.every((p, i) => {
      const q = b[i];
      return (
        q !== undefined &&
        p.latitude === q.latitude &&
        p.longitude === q.longitude
      );
    })
  );
}
