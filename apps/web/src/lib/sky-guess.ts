/**
 * The sky as it probably is where the reader is, guessed from what the
 * browser knows before anything has been fetched. Drawn as the page's first
 * paint (sky-guess-inline.ts), in place of the stand-in day sky, until the
 * page has found its place and drawn the sky that is really there.
 *
 * Best is the place the reader was last located at, where a previous visit
 * kept one on the device and the device is still in that zone
 * (remembered-place.ts): the sky over where they were, which is where they
 * nearly always still are. Failing that, their clock and zone: a zone says
 * roughly where its clocks are — they keep the sun near the meridian of its
 * standard offset (standard-offset.ts) — and the zone's region says roughly
 * how far from the equator. Together they place the reader within an hour
 * or two of the sun, which is all a guess at the sky needs: the real sky
 * eases in over it, and an hour's error only ever shows around dawn and
 * dusk, where the guess is at least the right side of day.
 *
 * Browser-only: a guess belongs to the reader's clock, which the server has
 * no view of.
 */
import type { HorizonCoordinates } from "@horizon-time/core";
import { rememberedPlace } from "./remembered-place";
import { glowPercents, skyAt, type Sky, type SkyScheme } from "./sky";
import { standardOffset } from "./standard-offset";

/** The custom properties on `<html>` the guess is drawn through, read by the
    stand-in sky's ground (Sky.svelte) with the stand-in's own values as the
    fallbacks for a page the guess never ran on. Inherited rather than
    registered, so they reach the ground wherever it is in the page. */
export const GUESS_PROPERTIES = {
  color: "--sky-guess-color",
  clouds: "--sky-guess-clouds",
  stars: "--sky-guess-stars",
  x: "--sky-guess-x",
  y: "--sky-guess-y",
  reach: "--sky-guess-reach",
  glow: (stop: number) => `--sky-guess-glow-${stop}`,
};

/** A latitude for each region a zone's name starts with, about where the
    people in it mostly are. Rough by design: the Americas run pole to pole
    under one prefix, and a guess that is an hour out at the solstices there
    is still the right sky for the time of day. */
const REGION_LATITUDES: Record<string, number> = {
  Europe: 50,
  America: 38,
  Asia: 32,
  Africa: 8,
  Australia: -30,
  Pacific: -15,
  Indian: -15,
  Antarctica: -70,
};
const DEFAULT_LATITUDE = 35;

/** Where the reader probably is: `standardOffset` is the zone's standard
    (non-DST) offset in minutes west of UTC, as `getTimezoneOffset` counts
    it, and `region` the first segment of its IANA name, if any. */
export function guessPlace(
  standardOffset: number,
  region: string | undefined,
): HorizonCoordinates {
  const latitude =
    (region ? REGION_LATITUDES[region] : undefined) ?? DEFAULT_LATITUDE;
  /* Four minutes of clock per degree of longitude, east being ahead. */
  const longitude = Math.max(-180, Math.min(180, -standardOffset / 4));
  return { latitude, longitude };
}

/** The guess as the page draws it: the sky's scheme, and the custom
    properties (`GUESS_PROPERTIES`) with their values. */
export function guessedSky(sky: Sky): {
  scheme: SkyScheme;
  properties: Record<string, string>;
} {
  const centre = glowPercents(sky.glowCentre);
  const properties: Record<string, string> = {
    [GUESS_PROPERTIES.color]: sky.color,
    [GUESS_PROPERTIES.clouds]: String(sky.clouds),
    [GUESS_PROPERTIES.stars]: String(sky.stars),
    [GUESS_PROPERTIES.x]: centre.x,
    [GUESS_PROPERTIES.y]: centre.y,
    [GUESS_PROPERTIES.reach]: centre.reach,
  };
  sky.glow.forEach((stop, i) => (properties[GUESS_PROPERTIES.glow(i)] = stop));
  return { scheme: sky.scheme, properties };
}

/** The sky guessed for `now`: over the place a previous visit remembered,
    else over the one the browser's zone suggests. */
export function guessSky(now: Date) {
  return guessedSky(skyAt(now, rememberedPlace(now) ?? zonePlace(now)));
}

/** Where the browser's own zone suggests the reader is. */
function zonePlace(now: Date) {
  let region: string | undefined;
  try {
    region = Intl.DateTimeFormat().resolvedOptions().timeZone?.split("/")[0];
  } catch {
    /* No zone name to go on; the offset still places the reader. */
  }
  return guessPlace(standardOffset(now), region);
}
