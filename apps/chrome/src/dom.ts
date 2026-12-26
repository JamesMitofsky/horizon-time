/**
 * The extension's own pages find their elements by ID, in markup shipped
 * beside the script. Checked as they're found, so a renamed or retyped
 * element fails at once, by name, rather than later as a property of null.
 */
export function byId<T extends HTMLElement>(
  id: string,
  type: abstract new () => T,
): T {
  const el = document.getElementById(id);
  if (!(el instanceof type))
    throw new TypeError(`#${id} is missing or not a ${type.name}`);
  return el;
}

/** A `<select>`'s value as the one of `options` it is. The select offers
    only those, so another is a mistake in the markup, said at once. */
export function selected<T extends string>(
  select: HTMLSelectElement,
  options: readonly T[],
): T {
  const found = options.find((option) => option === select.value);
  if (found === undefined)
    throw new RangeError(`unexpected option ${select.value}`);
  return found;
}
