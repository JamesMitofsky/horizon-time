/**
 * How much of the site's song plays at a moment: all of it, but for a
 * quarter of an hour either side of sunset, when the parts leave one by one
 * until only its drone is left, and then come back.
 *
 * Measured against the sunset in Horizon Time's own terms, so the song reads
 * the way the page's reading does: the first part leaves at
 * `WINDOW_MINUTES` tilset, the drone plays alone from `DRONE_MINUTES` tilset
 * to as many pastset, and every part is back by `WINDOW_MINUTES` pastset.
 * Time rather than the sun's height, since a height that opens or closes the
 * window can lie beyond a low noon or a shallow midnight far from the
 * equator, and the song would jump at the turn of the day instead.
 *
 * A day or night shorter than two windows shrinks them to fit half of it,
 * so the song is whole where the reading turns from one crossing to the
 * other and never jumps there. Where the sun doesn't both rise and set
 * (above the polar circles, at times), there is no sunset, and the song
 * plays whole.
 */
import type { HorizonCoordinates } from "@horizon-time/core";
import { horizonPair } from "../horizon-pair";

/** Minutes either side of sunset over which the parts leave and return. */
export const WINDOW_MINUTES = 15;
/** Minutes either side of sunset for which the drone plays alone. */
export const DRONE_MINUTES = 3;

const MINUTE_MS = 60_000;

/** How much of the song plays at `at` over `place`, from 1, all of it, to 0,
    the drone alone. The player (hocket-player.js, as its `daylight`) keeps
    that share of the parts, nearest the listener first, and darkens the mix
    as it falls. */
export function songPresence(at: Date, place: HorizonCoordinates): number {
  const pair = horizonPair(at, place);
  if (!pair || pair.reading.crossingKind !== "sunset") return 1;
  const { reading, flipside } = pair;

  /* From the crossing itself rather than the reading's whole minutes, so a
     dragged slider moves the song smoothly. */
  const fromSunset =
    Math.abs(at.getTime() - reading.crossing.getTime()) / MINUTE_MS;
  const halfPhase =
    Math.abs(flipside.crossing.getTime() - reading.crossing.getTime()) /
    MINUTE_MS /
    2;
  const fit = Math.min(1, halfPhase / WINDOW_MINUTES);
  return Math.min(
    1,
    Math.max(
      0,
      (fromSunset - DRONE_MINUTES * fit) /
        ((WINDOW_MINUTES - DRONE_MINUTES) * fit),
    ),
  );
}
