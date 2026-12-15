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
