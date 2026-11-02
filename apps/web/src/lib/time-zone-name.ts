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

/** The clock a zone keeps, by the name it goes by — `Mountain Time`, `India
    Standard Time` — with its offset from UTC at an instant, since daylight
    saving moves it: `Mountain Time, UTC−6`. A zone with no such name in
    this runtime's `Intl`, which names it by its offset instead, is given
    the offset alone. */
export function clockName(zone: string, at: Date, offset: string): string {
  try {
    const name = new Intl.DateTimeFormat(undefined, {
      timeZone: zone,
      timeZoneName: "longGeneric",
    })
      .formatToParts(at)
      .find((part) => part.type === "timeZoneName")?.value;
    return name && !/^(GMT|UTC)\b/.test(name) ? `${name}, ${offset}` : offset;
  } catch {
    return offset;
  }
}
