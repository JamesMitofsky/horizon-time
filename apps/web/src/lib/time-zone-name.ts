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
