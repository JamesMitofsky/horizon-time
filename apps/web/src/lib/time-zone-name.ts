/**
 * A time zone named as a reader knows it: by its city rather than by its
 * IANA name.
 */

/** A zone's city, then the places that hold it, nearest first —
    `America/Argentina/Buenos_Aires` as `Buenos Aires, Argentina`. A zone not
    named for a city (`UTC`) is named as it is. */
export function timeZoneName(zone: string): string {
  const [, ...places] = zone.split("/");
  const parts = places.length ? places.reverse() : [zone];
  return parts.map((part) => part.replace(/_/g, " ")).join(", ");
}
