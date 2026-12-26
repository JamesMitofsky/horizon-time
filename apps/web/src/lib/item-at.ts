/**
 * `list[index]`, for an index the caller's own arithmetic says is in range
 * (a row found by `findIndex` and checked, a neighbour inside a loop's
 * bounds). Throws where it isn't, so a slip in that arithmetic fails at once
 * and by name, rather than as `undefined` read as a number somewhere later.
 */
export function itemAt<T>(list: readonly T[], index: number): T {
  if (!Number.isInteger(index) || index < 0 || index >= list.length)
    throw new RangeError(`index ${index} outside 0..${list.length - 1}`);
  return list[index] as T;
}
