/**
 * A moment on the Horizon Time converter, as a shareable link carries it: the
 * instant, the place its Horizon reading is taken at, and the time zone the
 * sender read its wall-clock time in.
 *
 * The link names a page rendered on demand (`MOMENT_PATH`) rather than the
 * converter's own static page, because a link preview is built from the HTML a
 * crawler fetches, and only a server can put this moment's image into that
 * HTML. The static page stays the canonical one.
 *
 * Only the instant and the place are carried, never the readings themselves:
 * the image and the page both recompute them, so a link can only ever show a
 * true reading, and no one can mint an image on this domain saying whatever
 * they like.
 */
import { z } from "zod";
// Relative rather than `@/`, because astro.config.mjs imports this module too,
// and the config is loaded before the alias exists.
import { horizonTime } from "./horizon-time";

/** The converter's own page, which a shared moment names as canonical. */
export const CONVERTER_PATH = "/stuff/horizon-time-converter";
/** The page a shared moment opens. */
export const MOMENT_PATH = `${CONVERTER_PATH}/moment`;
/** That page's link-preview image. */
export const MOMENT_IMAGE_PATH = `${MOMENT_PATH}.png`;
/** That image's size: what Open Graph consumers crop to without cutting
    anything off. */
export const MOMENT_IMAGE_SIZE = { width: 1200, height: 630 } as const;

/** A located position is held at two decimal places, about a kilometre, since
    whatever the converter holds ends up in its link: a link is made to be
    passed around, and a device fix to four places would hand out the sender's
    street. The sun crosses a kilometre of longitude in about four seconds, so
    the reading barely moves. */
const SHARED_COORDINATE_DECIMALS = 2;

const isTimeZone = (value: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

const coordinate = (limit: number) => z.coerce.number().min(-limit).max(limit);

const momentParams = z.object({
  at: z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
  lat: coordinate(90),
  lon: coordinate(180),
  tz: z.string().refine(isTimeZone, "Not a known time zone"),
});

export interface HorizonMoment {
  at: Date;
  latitude: number;
  longitude: number;
  /** IANA zone the sender's wall-clock time is shown in. */
  timeZone: string;
}

/** The moment a link names, or null if any part of it is missing or invalid —
    a page given half a moment shows the converter's default instead. */
export function parseHorizonMoment(
  params: URLSearchParams,
): HorizonMoment | null {
  const result = momentParams.safeParse(Object.fromEntries(params));
  if (!result.success) return null;
  const { at, lat, lon, tz } = result.data;
  return { at, latitude: lat, longitude: lon, timeZone: tz };
}

/** The query that names a moment, in one fixed order, so the same moment is
    always the same URL — one cache entry for the image, not one per ordering.
    The instant keeps its milliseconds: a reading resolved from the Horizon
    side lands partway through a second, and flooring it could read a minute
    short on the other end. */
export function horizonMomentSearch({
  at,
  latitude,
  longitude,
  timeZone,
}: HorizonMoment): string {
  return new URLSearchParams({
    at: at.toISOString(),
    lat: String(latitude),
    lon: String(longitude),
    tz: timeZone,
  }).toString();
}

/** A located coordinate as the converter holds it; see
    `SHARED_COORDINATE_DECIMALS`. */
export const roundForSharing = (value: number) =>
  +value.toFixed(SHARED_COORDINATE_DECIMALS);

/** The two readings a moment is shown as, worked out from the moment itself:
    its Horizon Time at its place, and its wall-clock time in its zone. */
export function momentReadings({
  at,
  latitude,
  longitude,
  timeZone,
}: HorizonMoment) {
  const time = horizonTime(at, { latitude, longitude });
  return {
    /* Null only above the polar circles, where the sun has no pair of
       crossings to measure from; the converter shows the same dash. */
    horizon: time ? `${time.display} ${time.label}` : "—",
    sexagesimal: at.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone,
      timeZoneName: "short",
    }),
  };
}

/** A moment's page title, which is also its link preview's title:
    `3:02 tilset (3:42 PM EDT)`. */
export function momentTitle(moment: HorizonMoment): string {
  const { horizon, sexagesimal } = momentReadings(moment);
  return `${horizon} (${sexagesimal})`;
}
