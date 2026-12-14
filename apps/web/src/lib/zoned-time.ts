/**
 * Wall-clock dates and times in a named IANA zone, worked out with nothing but
 * `Intl`, so the same code runs on the server and in the browser whatever zone
 * the machine itself is in.
 */

const pad = (n: number) => String(n).padStart(2, "0");

/** Whether this runtime's `Intl` knows `value` as a time zone. */
export const isTimeZone = (value: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

/** `value` as this runtime's `Intl` spells the zone it names — `asia/tokyo`
    as `Asia/Tokyo` — or null for a name it doesn't know. Spelt one way, so a
    zone already chosen can be recognised when it is chosen again. */
export const canonicalTimeZone = (value: string) => {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: value,
    }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
};

/** The wall-clock fields of an instant in a zone. `date` is `YYYY-MM-DD` and
    `time` is `HH:MM`; `asUtc` is those same fields read as if they were UTC,
    which is what makes two of them comparable by plain subtraction. */
export function zonedFields(instant: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
    /* Every field asked for above is in the parts. */
  ) as Record<"year" | "month" | "day" | "hour" | "minute" | "second", string>;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
    asUtc: Date.UTC(
      +parts.year,
      +parts.month - 1,
      +parts.day,
      +parts.hour,
      +parts.minute,
      +parts.second,
    ),
  };
}

/** The instant a wall-clock date (`YYYY-MM-DD`) and time (`HH:MM`) name in a
    zone, or null if they don't parse. Two passes settle the zone's offset at
    that instant, DST changes included. A time a spring-forward skips — in some
    zones that is midnight itself — has no instant, so it is read with the
    offset from before the gap, landing just after it: 00:00 skipped to 01:00
    becomes 01:00. */
export function zonedInstant(
  date: string,
  time: string,
  timeZone: string,
): Date | null {
  const wall = Date.parse(`${date}T${time}:00Z`);
  if (Number.isNaN(wall)) return null;
  const offset = (t: number) =>
    zonedFields(new Date(t), timeZone).asUtc - Math.floor(t / 1000) * 1000;
  const first = wall - offset(wall);
  const instant = wall - offset(first);
  if (zonedFields(new Date(instant), timeZone).asUtc === wall)
    return new Date(instant);
  // In a gap the two passes straddle it. A gap only ever opens when the offset
  // grows, so the smaller of the two is the one from before it.
  return new Date(wall - Math.min(offset(first), offset(instant)));
}

/** A zone's offset from GMT at an instant, in minutes: 540 in Tokyo, −210
    in Newfoundland's winter. GMT is the reference the site names offsets
    against; for any instant a `Date` holds it is the same zero as UTC. */
export const gmtOffsetMinutes = (instant: Date, timeZone: string) =>
  Math.round(
    (zonedFields(instant, timeZone).asUtc -
      Math.floor(instant.getTime() / 1000) * 1000) /
      60_000,
  );

/** A zone's offset from GMT at an instant, as a clock's face would name it:
    `GMT+9`, `GMT−3:30`, or `GMT` itself. At the instant rather than once
    for the zone, since daylight saving moves it: London is `GMT+1` in
    summer, so GMT names the reference, never London's clock. Built here
    rather than taken from `Intl`'s offset names, which say `GMT` in most
    locales but `UTC` in some (French among them). */
export function gmtOffsetName(instant: Date, timeZone: string): string {
  const offset = gmtOffsetMinutes(instant, timeZone);
  if (!offset) return "GMT";
  const hours = Math.floor(Math.abs(offset) / 60);
  const minutes = Math.abs(offset) % 60;
  return `GMT${offset > 0 ? "+" : "−"}${hours}${minutes ? `:${pad(minutes)}` : ""}`;
}

const DAY_MS = 86_400_000;

/** Midnight UTC on an instant's calendar day in a zone: a whole-day count,
    free of the zone's offset, so two of them differ by an exact multiple of a
    day even across a DST change. */
const zonedDayStart = (instant: Date, timeZone: string) => {
  const { asUtc } = zonedFields(instant, timeZone);
  return asUtc - (asUtc % DAY_MS);
};

/** How many calendar days `instant` falls after `from`, both read in `timeZone`:
    0 on the same date, 1 the next, -1 the one before. */
export const zonedDaysBetween = (from: Date, instant: Date, timeZone: string) =>
  Math.round(
    (zonedDayStart(instant, timeZone) - zonedDayStart(from, timeZone)) / DAY_MS,
  );

/** The first instant of the calendar day after `instant`'s, in a zone. */
export function zonedNextMidnight(instant: Date, timeZone: string): Date {
  const next = new Date(zonedDayStart(instant, timeZone) + DAY_MS);
  const date = `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
  // Non-null: the date is built from numbers, so it always parses.
  return zonedInstant(date, "00:00", timeZone)!;
}
