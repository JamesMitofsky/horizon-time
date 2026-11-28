/**
 * How much of the site's song plays at a moment: all of it by day and by
 * night, thinning through the last of the daylight until only its drone is
 * left as the sun sets, and filling back in through the dusk after.
 *
 * Measured against the sunset in Horizon Time's own terms rather than the
 * sun's height, so the song reads the way the page's reading does: it starts
 * to thin `THINNING_MINUTES` tilset, is the drone alone from 0:00 to
 * `DRONE_MINUTES` pastset, and is whole again by `RETURN_MINUTES` pastset,
 * about when civil twilight ends at mid-latitudes. A height would follow the
 * sky's colours more closely far from the equator, but a sun whose noon is
 * low, or whose midnight is shallow, never passes the heights that open and
 * close the window, and the song would jump at the turn of the day instead.
 *
 * A short day or night shrinks the window to fit half its phase, so the song
 * is always whole where the reading turns from one crossing to the other and
 * never jumps there. Where the sun doesn't both rise and set (above the polar
 * circles, at times), there is no sunset to thin for, and the song plays
 * whole.
 */
import type { HorizonCoordinates } from "@horizon-time/core";
import { horizonPair } from "../horizon-pair";

/** Minutes tilset at which the first part leaves. */
export const THINNING_MINUTES = 40;
/** Minutes pastset for which the drone plays alone. */
export const DRONE_MINUTES = 5;
/** Minutes pastset by which every part is back. */
export const RETURN_MINUTES = 30;

const MINUTE_MS = 60_000;

/** How much of the song plays at `at` over `place`, from 1, all of it, to 0,
    the drone alone. The player (hocket-player.js, as its `daylight`) keeps
    that share of the parts, nearest the listener first, and darkens the mix
    as it falls. */
export function songPresence(at: Date, place: HorizonCoordinates): number {
  const pair = horizonPair(at, place);
  if (!pair || pair.reading.crossingKind !== "sunset") return 1;
  const { reading, flipside } = pair;

  /* From the crossing itself rather than the reading's whole seconds, so a
     dragged slider moves the song smoothly. */
  const sinceSunset = (at.getTime() - reading.crossing.getTime()) / MINUTE_MS;
  const halfPhase =
    Math.abs(flipside.crossing.getTime() - reading.crossing.getTime()) /
    MINUTE_MS /
    2;

  if (sinceSunset < 0) {
    return clamp(-sinceSunset / Math.min(THINNING_MINUTES, halfPhase));
  }
  const fit = Math.min(1, halfPhase / RETURN_MINUTES);
  return clamp(
    (sinceSunset - DRONE_MINUTES * fit) /
      ((RETURN_MINUTES - DRONE_MINUTES) * fit),
  );
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));
