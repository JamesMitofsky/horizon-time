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
import { horizonPair, pairText, readingText } from "./horizon-pair";
import {
  isTimeZone,
  zonedDaysBetween,
  zonedFields,
  zonedNextMidnight,
} from "./zoned-time";

/** A link-preview card's size — a shared moment's, and the current reading's
    that previews every other page: what Open Graph consumers crop to without
    cutting anything off. */
export const MOMENT_IMAGE_SIZE = { width: 1200, height: 630 } as const;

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

/** The two readings a moment is shown as, worked out from the moment itself:
    its Horizon Time at its place, and its wall-clock time in its zone. The
    zone itself is left unnamed: a reading is read at a glance, and the page
    the link opens names it. The Horizon reading comes as its two halves,
    for setting the flipside smaller beneath it, and as one line of text
    holding both, for where there is no type to do that in. */
export function momentReadings({
  at,
  latitude,
  longitude,
  timeZone,
}: HorizonMoment) {
  const pair = horizonPair(at, { latitude, longitude });
  return {
    /* Null only above the polar circles, where the sun has no pair of
       crossings to measure from; the converter shows the same dash. */
    horizon: pair ? readingText(pair.reading) : "—",
    flipside: pair ? readingText(pair.flipside) : null,
    horizonPair: pair ? pairText(pair) : "—",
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
    the moment's zone: `Today`, `Tomorrow`, `Yesterday`, the weekday's full name
    for the rest of the coming week — `Thursday` — and otherwise a short date —
    `Oct. 4`, with the year once it isn't this one. Relative to `now`, so it
    reads true only on the day it was worked out; whatever caches it must let
    it go after `momentDayLifetime`. */
export function momentDay({ at, timeZone }: HorizonMoment, now: Date): string {
  const days = zonedDaysBetween(now, at, timeZone);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";

  const part = (options: Intl.DateTimeFormatOptions) =>
    at.toLocaleDateString("en-US", { ...options, timeZone });

  if (days > 1 && days < WEEKDAY_HORIZON) return part({ weekday: "long" });

  /* The month's name in its short form, with a period only where that cuts
     it short: `Oct.`, but `May`. */
  const shortMonth = part({ month: "short" });
  const month =
    shortMonth === part({ month: "long" }) ? shortMonth : `${shortMonth}.`;
  const date = `${month} ${part({ day: "numeric" })}`;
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
    Horizon reading with its flipside, and the day too unless it is today —
    `3:02 tilset (9:10 pastrise)`, `3:02 tilset (9:10 pastrise) · Tomorrow`.
    The preview image and the page itself both carry the wall-clock time.
    Relative to `now`, as `momentDay` is. */
export function momentTitle(moment: HorizonMoment, now: Date): string {
  const { horizonPair } = momentReadings(moment);
  const day = momentDay(moment, now);
  return day === "Today" ? horizonPair : `${horizonPair} · ${day}`;
}
