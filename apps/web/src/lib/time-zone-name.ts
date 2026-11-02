/**
 * A time zone named as a reader knows it: by its city rather than by its
 * IANA name.
 */
import { gmtOffsetName } from "./zoned-time";

/** Zones that keep no place's clock: GMT under each of its names, and the
    fixed `Etc/GMT±N` offsets. Their IANA names can't be shown as they
    are: one may say `UTC`, and the `Etc/` ones count west as positive, as
    POSIX does, so `Etc/GMT+5` is five hours *behind* GMT. */
const OFFSET_ZONE =
  /^(Etc\/.+|UTC|UCT|GMT|GMT0|GMT[+-]0|Greenwich|Universal|Zulu)$/;

/** A zone's city, then the places that hold it, nearest first —
    `America/Argentina/Buenos_Aires` as `Buenos Aires, Argentina`. A zone
    that keeps no place's clock is named by its offset, the same at every
    instant: `UTC` as `GMT`, `Etc/GMT+5` as `GMT−5`. */
export function timeZoneName(zone: string): string {
  if (OFFSET_ZONE.test(zone)) {
    try {
      return gmtOffsetName(new Date(), zone);
    } catch {
      return zone;
    }
  }
  const [, ...places] = zone.split("/");
  const parts = places.length ? places.reverse() : [zone];
  return parts.map((part) => part.replace(/_/g, " ")).join(", ");
}

/** The clock a zone keeps, by the name it goes by — `Mountain Time`, `India
    Standard Time` — with its offset from GMT at an instant, since daylight
    saving moves it: `Mountain Time, GMT−6`. A zone with no such name in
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
