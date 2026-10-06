/**
 * A moment on the Horizon Time converter, as a shareable link carries it: the
 * instant, the place its Horizon reading is taken at, and the time zone the
 * sender read its wall-clock time in.
 *
 * The link names a page rendered on demand (`SHARED_PATH` in ./routes), because
 * a link preview is built from the HTML a crawler fetches, and only a server
 * can put this moment's image into that HTML.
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
import { zonedDaysBetween, zonedFields, zonedNextMidnight } from "./zoned-time";

/** A link-preview card's size — a shared moment's, and the current reading's
    that previews every other page: what Open Graph consumers crop to without
    cutting anything off. */
export const MOMENT_IMAGE_SIZE = { width: 1200, height: 630 } as const;

/** A located position is held at two decimal places, about a kilometre, since
    whatever the converter holds ends up in its link: a link is made to be
    passed around, and a device fix to four places would hand out the sender's
    street. The sun crosses a kilometre of longitude in about four seconds, so
    the reading barely moves. */
const SHARED_COORDINATE_DECIMALS = 2;

/** Whether this runtime's `Intl` knows `value` as a time zone. */
export const isTimeZone = (value: string) => {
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

/** A place as a shared moment names it: by its coordinates rather than by a
    name the link carries, since a link is anyone's to write, and a name in it
    would put their words on this site — `38.91°N, 77.04°W`. */
export const formatCoordinates = (latitude: number, longitude: number) =>
  `${Math.abs(latitude)}°${latitude < 0 ? "S" : "N"}, ${Math.abs(longitude)}°${longitude < 0 ? "W" : "E"}`;

/** The two readings a moment is shown as, worked out from the moment itself:
    its Horizon Time at its place, and its wall-clock time in its zone. The
    zone itself is left unnamed: a reading is read at a glance, and the page
    the link opens names it. */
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
    localTime: at.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone,
    }),
  };
}

/** Days ahead within which a moment is named by its weekday. A week out the
    weekday is today's again, so from there on only a date is unambiguous. */
const WEEKDAY_HORIZON = 7;

/** The day a moment falls on, as the sender would say it on `now`'s date in
    the moment's zone: `Today`, `Tomorrow`, `Yesterday`, a short weekday for the
    rest of the coming week — `Thu.` — and otherwise a short date — `Oct. 4`,
    with the year once it isn't this one. Relative to `now`, so it reads true
    only on the day it was worked out; whatever caches it must let it go after
    `momentDayLifetime`. */
export function momentDay({ at, timeZone }: HorizonMoment, now: Date): string {
  const days = zonedDaysBetween(now, at, timeZone);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";

  const part = (options: Intl.DateTimeFormatOptions) =>
    at.toLocaleDateString("en-US", { ...options, timeZone });
  /* A weekday or month name in its short form, with a period only where that
     cuts it short: `Thu.` and `Oct.`, but `May`. */
  const abbreviated = (field: "weekday" | "month") => {
    const short = part({ [field]: "short" });
    return short === part({ [field]: "long" }) ? short : `${short}.`;
  };

  if (days > 1 && days < WEEKDAY_HORIZON) return abbreviated("weekday");

  const date = `${abbreviated("month")} ${part({ day: "numeric" })}`;
  const year = zonedFields(at, timeZone).date.slice(0, 4);
  return year === zonedFields(now, timeZone).date.slice(0, 4)
    ? date
    : `${date}, ${year}`;
}

/** How many whole seconds a `momentDay` worked out on `now` stays true: until
    the next midnight in the moment's zone, when `Tomorrow` becomes `Today`.
    At least one, so a cache header built from it is never zero. */
export function momentDayLifetime(
  { timeZone }: HorizonMoment,
  now: Date,
): number {
  const left = zonedNextMidnight(now, timeZone).getTime() - now.getTime();
  return Math.max(1, Math.floor(left / 1000));
}

/** A moment's page title, which is also its link preview's title: the
    Horizon reading, and the day too unless it is today — `3:02 tilset`,
    `3:02 tilset · Tomorrow`. The preview image and the page itself both carry
    the wall-clock time. Relative to `now`, as `momentDay` is. */
export function momentTitle(moment: HorizonMoment, now: Date): string {
  const { horizon } = momentReadings(moment);
  const day = momentDay(moment, now);
  return day === "Today" ? horizon : `${horizon} · ${day}`;
}
