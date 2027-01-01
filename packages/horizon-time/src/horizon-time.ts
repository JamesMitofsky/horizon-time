/**
 * Horizon Time (LHST) — the Paragonday Systems solar-relative time standard.
 *
 * A sun cycle runs sunrise to sunrise and is split by sunset into a daytime and
 * a nighttime phase. Position within the cycle is expressed against the horizon
 * rather than the meridian:
 *
 *     phase      counting up from    counting down to
 *     daytime    pastrise            tilset
 *     nighttime  pastset             tilrise
 *
 * Durations are unsigned. The published standard prefixes a countdown with `−`
 * to reinforce its direction, but the label already states it — `til` means
 * until, `past` means since — and in practice the minus read as "past", which
 * is the one thing it does not mean. The word carries the direction; the number
 * is always positive.
 *
 * The standard pairs both halves to situate an observer completely. The reading,
 * `horizonTime`, is the half belonging to the *nearer* crossing: it counts up
 * from the crossing just passed until the next one is closer, then counts down
 * to that. So a cycle reads pastrise → tilset → pastset → tilrise → pastrise,
 * switching at each crossing and at the midpoint of each phase. The other half,
 * `horizonFlipside`, counts the same instant from or to the farther crossing,
 * so it reads tilset beside pastrise, pastrise beside tilset, and likewise
 * through the night. Everything that shows a reading shows its flipside too,
 * as the secondary of the two.
 *
 * Crossings are solved by suncalc at `CROSSING_ALTITUDE`, the USNO convention
 * Paragonday adopts.
 */
import { addTime, getPosition, getTimes, times } from "suncalc";
import * as z from "zod/mini";

export type HorizonCrossing = "sunrise" | "sunset";
export type HorizonDirection = "elapsed" | "countdown";
/** Every label, in the order a sun cycle reads them. */
export const HORIZON_LABELS = [
  "pastrise",
  "tilset",
  "pastset",
  "tilrise",
] as const;
export type HorizonLabel = (typeof HORIZON_LABELS)[number];

/** A place on Earth: finite degrees, latitude within ±90 and longitude
    within ±180. The schema is the type's source, so what's checked at a
    boundary (JSON, storage, a message) and what the code assumes can't drift
    apart. */
export const HorizonCoordinatesSchema = z.object({
  latitude: z.number().check(z.gte(-90), z.lte(90)),
  longitude: z.number().check(z.gte(-180), z.lte(180)),
});
export type HorizonCoordinates = z.infer<typeof HorizonCoordinatesSchema>;

/** Whether `value`, from anywhere untyped, is a place on Earth
    (`HorizonCoordinatesSchema`). */
export const isHorizonCoordinates = (
  value: unknown,
): value is HorizonCoordinates =>
  HorizonCoordinatesSchema.safeParse(value).success;

export interface HorizonTime {
  /** Paragonday's label for this duration. */
  label: HorizonLabel;
  direction: HorizonDirection;
  /** The crossing the label names — the nearer of the two bracketing this moment. */
  crossing: Date;
  crossingKind: HorizonCrossing;
  /** Whole seconds between now and that crossing. Never negative. */
  seconds: number;
  /** Unsigned clock form, e.g. `4:30`. The label says which way it runs. */
  display: string;
  /** `PT4H30M` — the duration form the HTML `datetime` attribute takes. */
  duration: string;
  /**
   * When `display` next changes: the coming minute tick, or the switch to the
   * other half of the phase, whichever lands first. Computed here so a caller
   * scheduling a repaint cannot sleep through the midpoint switch.
   */
  changesAt: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

const LABELS: Record<
  HorizonDirection,
  Record<HorizonCrossing, HorizonLabel>
> = {
  elapsed: { sunrise: "pastrise", sunset: "pastset" },
  countdown: { sunrise: "tilrise", sunset: "tilset" },
};

/**
 * Beyond ±66.5641° the sun can stay above or below the horizon for a whole sun
 * cycle, and suncalc returns null for the crossing that never happens.
 * Paragonday covers that span with a *sundip* — solar nadir standing in for a
 * collapsed sunset and sunrise — which is deliberately not implemented here:
 * the one caller is a fixed temperate location that cannot reach it, and a
 * sundip written blind is worse than an honest null. `getTimes` also sets
 * `alwaysUp` / `alwaysDown` on those cycles, but against its own -0.833° row,
 * so a real implementation would branch on the noon altitude against
 * `CROSSING_ALTITUDE` instead.
 */
const isCrossing = (date: Date | null): date is Date => date !== null;

/**
 * The sun's altitude at sunrise and sunset, in degrees: its geometric centre
 * 50′ below the true horizon, which is 34′ (0.5667°) of standard atmospheric
 * refraction plus its 16′ (0.2667°) angular semidiameter.
 */
export const CROSSING_ALTITUDE = -50 / 60;

/* suncalc's own sunrise and sunset round this to -0.833°, and its getTimes only
   solves the angles in its shared `times` table, so Horizon Time adds a row of
   its own. Checked by name first because a module can be evaluated more than
   once in a process (dev-server HMR), and each run would add another row. */
const RISE = "horizonSunrise";
const SET = "horizonSunset";
if (!times.some(([, riseName]) => riseName === RISE))
  addTime(CROSSING_ALTITUDE, RISE, SET);

const asCrossing = (value: unknown): Date | null =>
  value instanceof Date ? value : null;

/**
 * Sunrise and sunset at `CROSSING_ALTITUDE` for the UTC solar day `date` falls
 * in, the way suncalc's `getTimes` anchors it; null for a crossing the sun
 * doesn't make that day.
 */
export function sunCrossings(
  date: Date,
  latitude: number,
  longitude: number,
): { sunrise: Date | null; sunset: Date | null } {
  const result = getTimes(date, latitude, longitude);
  return { sunrise: asCrossing(result[RISE]), sunset: asCrossing(result[SET]) };
}

/**
 * Every crossing in the three-day window around `now`, in order. Three days
 * because the pair bracketing this moment can straddle a calendar boundary in
 * either direction, and because a sun cycle is not a calendar day: the night
 * running through midnight is bracketed by yesterday's sunset and today's
 * sunrise. The window is taken in UTC milliseconds, so a DST change cannot
 * shift which days suncalc is asked about.
 */
const crossingsAround = (
  now: Date,
  latitude: number,
  longitude: number,
): { at: Date; kind: HorizonCrossing }[] =>
  [-1, 0, 1]
    .flatMap((offsetDays) => {
      const { sunrise, sunset } = sunCrossings(
        new Date(now.getTime() + offsetDays * DAY_MS),
        latitude,
        longitude,
      );
      return [
        ...(isCrossing(sunrise)
          ? [{ at: sunrise, kind: "sunrise" as const }]
          : []),
        ...(isCrossing(sunset)
          ? [{ at: sunset, kind: "sunset" as const }]
          : []),
      ];
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime());

/**
 * Floors to the minute in both directions, so either way the number is the
 * whole minutes that lie between now and the crossing. An elapsed count that
 * rounded up would claim a minute that had not finished. A countdown is
 * floored for the same reason, though that comes at a cost: through the last
 * minute before its crossing it already reads 0:00 while the sun has yet to
 * cross, which only rounding up would avoid.
 *
 * Flooring both halves is what keeps the pair honest. A reading and its
 * flipside then add up to the phase's length in whole minutes or a minute
 * short of it, never more. Rounding the countdown up would make them overstate
 * the phase by a minute about half the time. The minute ticks in `count`'s
 * `changesAt` are worked out for floored values too, so the countdown changes
 * the millisecond after it leaves a whole minute rather than as it reaches one.
 */
const format = (seconds: number) => {
  const totalMinutes = Math.floor(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return {
    display: `${hours}:${String(minutes).padStart(2, "0")}`,
    duration: `PT${hours}H${minutes}M`,
  };
};

type Crossing = { at: Date; kind: HorizonCrossing };

/** The crossings either side of `now`: the last at or before it and the first
    after, or null where the sun doesn't make both within the window. */
function bracket(
  now: Date,
  { latitude, longitude }: HorizonCoordinates,
): { previous: Crossing; next: Crossing } | null {
  const crossings = crossingsAround(now, latitude, longitude);
  const previous = crossings
    .filter((c) => c.at.getTime() <= now.getTime())
    .at(-1);
  const next = crossings.find((c) => c.at.getTime() > now.getTime());
  return previous && next ? { previous, next } : null;
}

/** Ties hold on the elapsed half: the switch happens once the next crossing is
    strictly closer, so the moment of a crossing itself always reads as 0:00
    past that crossing rather than as a countdown to the one after it. */
const isNearerPrevious = (
  now: Date,
  { previous, next }: { previous: Crossing; next: Crossing },
) => now.getTime() - previous.at.getTime() <= next.at.getTime() - now.getTime();

/** `now` counted up from the previous crossing, or down to the next. */
function count(
  now: Date,
  { previous, next }: { previous: Crossing; next: Crossing },
  isElapsed: boolean,
): HorizonTime {
  const sincePrevious = now.getTime() - previous.at.getTime();
  const untilNext = next.at.getTime() - now.getTime();

  const direction: HorizonDirection = isElapsed ? "elapsed" : "countdown";
  const { at: crossing, kind } = isElapsed ? previous : next;
  const distanceMs = isElapsed ? sincePrevious : untilNext;
  const seconds = Math.max(0, Math.floor(distanceMs / 1000));

  /* An elapsed count changes on the minute measured *from* its crossing, a
     countdown on the minute measured *to* it — neither is the wall-clock
     minute, and the two land at different offsets within it. Seconds are
     floored, so a count up changes as it reaches the next whole minute, and
     a count down the millisecond after it leaves one: on a whole minute it
     still shows that minute. */
  const untilMinuteTick = isElapsed
    ? MINUTE_MS - (distanceMs % MINUTE_MS)
    : (distanceMs % MINUTE_MS) + 1;

  /* Both halves of the pair change hands at the first whole millisecond past
     the phase midpoint, where the next crossing becomes the closer one (a tie
     at the midpoint itself still reads as elapsed), and at that crossing,
     where the count down ends and the next phase's count up begins. Which of
     the two comes next depends on the half of the phase `now` is in, not on
     which way this count runs: the flipside of a count up is a count down in
     the same half, and switches at the same midpoint. */
  const untilSwitch =
    sincePrevious <= untilNext
      ? Math.floor((previous.at.getTime() + next.at.getTime()) / 2) +
        1 -
        now.getTime()
      : untilNext;

  return {
    label: LABELS[direction][kind],
    direction,
    crossing,
    crossingKind: kind,
    seconds,
    ...format(seconds),
    changesAt: new Date(
      now.getTime() + Math.max(1, Math.min(untilMinuteTick, untilSwitch)),
    ),
  };
}

/**
 * Horizon Time at a given place, or null where the sun does not cross the
 * horizon often enough to bracket this moment.
 */
export function horizonTime(
  now: Date,
  coordinates: HorizonCoordinates,
): HorizonTime | null {
  const ends = bracket(now, coordinates);
  return ends ? count(now, ends, isNearerPrevious(now, ends)) : null;
}

/**
 * The other half of the standard's pair: the same instant counted the other
 * way, from or to the *farther* of the two crossings bracketing it. Beside
 * `5:18 pastset` it reads `7:11 tilrise`, and the two together are the
 * phase's length (or a second short of it, since each is floored). Null
 * wherever `horizonTime` is.
 *
 * It changes hands when the reading does: at the phase's midpoint the reading
 * turns from counting up to counting down and this the other way, and at the
 * next crossing both start over on the next phase. Its `changesAt` follows its
 * own minute, which is measured from the other crossing than the reading's.
 */
export function horizonFlipside(
  now: Date,
  coordinates: HorizonCoordinates,
): HorizonTime | null {
  const ends = bracket(now, coordinates);
  return ends ? count(now, ends, !isNearerPrevious(now, ends)) : null;
}

/** Seconds until the displayed value changes, for scheduling the next repaint. */
export function secondsUntilNextTick(
  time: HorizonTime,
  now: Date = new Date(),
): number {
  return Math.max(
    1,
    Math.ceil((time.changesAt.getTime() - now.getTime()) / 1000),
  );
}

/** A calendar date, as an `<input type="date">` holds one: no time, no zone. */
export interface CalendarDate {
  year: number;
  /** 1–12. */
  month: number;
  day: number;
}

/**
 * A `YYYY-MM-DD` date (four or more digits of year), or null for anything
 * else, a day its month doesn't have included: `2026-02-30` is null rather
 * than quietly becoming March 2nd. The one reading of the form, for every
 * caller that holds dates as strings (a date input's value, a stored record).
 */
export function parseCalendarDate(value: string): CalendarDate | null {
  const match = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // Set as fields rather than through `Date.UTC`, which reads a year under
  // 100 as 1900 and up.
  const check = new Date(0);
  check.setUTCFullYear(year, month - 1, day);
  return check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
    ? { year, month, day }
    : null;
}

/** A `YYYY-MM-DD` string that `parseCalendarDate` reads, kept as the
    string: for records that store a date as text. */
export const CalendarDateString = z
  .string()
  .check(
    z.refine(
      (value) => parseCalendarDate(value) !== null,
      "Not a calendar date",
    ),
  );

/** One sunrise-to-sunrise cycle: its daytime runs `sunrise` → `sunset`, its
    nighttime `sunset` → `nextSunrise`. */
export interface SunCycle {
  date: CalendarDate;
  sunrise: Date;
  sunset: Date;
  nextSunrise: Date;
}

const HOUR_MS = 60 * MINUTE_MS;

/**
 * Milliseconds that mean solar time at `longitude` runs ahead of UTC. Used to
 * name a cycle's calendar date at the place itself rather than in whatever zone
 * the viewer happens to be in, without needing that place's time zone: a
 * sunrise in Tokyo is on the Tokyo date even when it is still yesterday in DC.
 */
const solarOffsetMs = (longitude: number) => (longitude / 15) * HOUR_MS;

/**
 * The sun cycle that starts with the sunrise on `date` at this place, or null
 * where the sun skips one of its three crossings (see `isCrossing`).
 *
 * suncalc returns the crossings around whichever solar transit is nearest the
 * instant it is handed, so it is handed that date's mean solar noon at this
 * longitude — the one instant that is unambiguously inside the date wherever
 * the place is.
 */
export function sunCycleOn(
  date: CalendarDate,
  { latitude, longitude }: HorizonCoordinates,
): SunCycle | null {
  const noon =
    Date.UTC(date.year, date.month - 1, date.day, 12) -
    solarOffsetMs(longitude);
  const { sunrise, sunset } = sunCrossings(new Date(noon), latitude, longitude);
  const { sunrise: nextSunrise } = sunCrossings(
    new Date(noon + DAY_MS),
    latitude,
    longitude,
  );
  if (!isCrossing(sunrise) || !isCrossing(sunset) || !isCrossing(nextSunrise))
    return null;
  return { date, sunrise, sunset, nextSunrise };
}

/** The calendar date, at this longitude, that `instant` falls on. */
const solarDateOf = (instant: Date, longitude: number): CalendarDate => {
  const shifted = new Date(instant.getTime() + solarOffsetMs(longitude));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
};

const addDays = (date: CalendarDate, days: number): CalendarDate => {
  const shifted = new Date(
    Date.UTC(date.year, date.month - 1, date.day + days),
  );
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
};

/**
 * Every date whose sun cycle could reach into `[start, end)`: the solar dates
 * the window touches, plus one on each side, because a cycle's night runs on
 * past its own date into the next morning.
 */
const solarDatesReaching = (
  start: Date,
  end: Date,
  longitude: number,
): CalendarDate[] => {
  const last = addDays(solarDateOf(end, longitude), 1);
  const lastMs = Date.UTC(last.year, last.month - 1, last.day);
  const dates: CalendarDate[] = [];
  for (
    let date = addDays(solarDateOf(start, longitude), -1);
    Date.UTC(date.year, date.month - 1, date.day) <= lastMs;
    date = addDays(date, 1)
  )
    dates.push(date);
  return dates;
};

/** A Horizon Time reading pinned to the sun cycle it was taken in. */
export interface HorizonReading {
  /** The date whose sunrise starts the cycle. */
  date: CalendarDate;
  label: HorizonLabel;
  /** Unsigned, as everywhere in this module: the label carries the direction. */
  seconds: number;
}

/**
 * The instant a reading names — the inverse of `horizonTime`. Null where the
 * cycle has no crossings to measure from, or where the duration overruns the
 * phase its label belongs to (`9:00 pastrise` on a day with eight hours of
 * daylight names no moment in that daytime).
 *
 * Any label is accepted for any moment in its phase, not only the half
 * `horizonTime` would choose: `5:00 tilset` and `2:00 pastrise` can name the
 * same instant, and both are valid readings of it.
 */
export function instantFromHorizonTime(
  { date, label, seconds }: HorizonReading,
  coordinates: HorizonCoordinates,
): Date | null {
  const cycle = sunCycleOn(date, coordinates);
  if (!cycle || seconds < 0) return null;

  const { sunrise, sunset, nextSunrise } = cycle;
  const [phaseStart, phaseEnd] =
    label === "pastrise" || label === "tilset"
      ? [sunrise, sunset]
      : [sunset, nextSunrise];

  const offsetMs = seconds * 1000;
  if (offsetMs > phaseEnd.getTime() - phaseStart.getTime()) return null;

  return label === "pastrise" || label === "pastset"
    ? new Date(phaseStart.getTime() + offsetMs)
    : new Date(phaseEnd.getTime() - offsetMs);
}

/**
 * The other half of any reading of `instant`, not only of the one
 * `horizonTime` would choose: the same instant counted from the other end of
 * the phase `label` places it in, under that end's label. `9:00 pastrise`
 * pairs with `3:20 tilset` as `3:20 tilset` pairs with it. A count down that
 * has reached its crossing pairs with the phase it ends, so at sunset
 * `0:00 tilset` pairs with the whole daytime's `pastrise`, where
 * `horizonFlipside` would give the night's `tilrise`.
 *
 * Null where `label` names no phase that holds `instant` (a count up from a
 * crossing that hasn't come, say), or where the sun skips a crossing. It has
 * no `changesAt`, because it reads an instant someone chose rather than a
 * clock.
 */
export function horizonCounterpart(
  label: HorizonLabel,
  instant: Date,
  { latitude, longitude }: HorizonCoordinates,
): Omit<HorizonTime, "changesAt"> | null {
  const t = instant.getTime();
  const crossings = crossingsAround(instant, latitude, longitude);
  const isElapsed = label === "pastrise" || label === "pastset";
  const kind: HorizonCrossing =
    label === "pastrise" || label === "tilrise" ? "sunrise" : "sunset";

  /* The crossing the label counts from — the last of its kind at or before
     the instant for a count up, the first at or after it for a count down —
     and the crossing beside it, the phase's other end, which the counterpart
     counts from. */
  const i = isElapsed
    ? crossings.findLastIndex((c) => c.kind === kind && c.at.getTime() <= t)
    : crossings.findIndex((c) => c.kind === kind && c.at.getTime() >= t);
  if (i < 0) return null;
  const other = crossings[isElapsed ? i + 1 : i - 1];
  // A phase runs between crossings of different kinds, around the instant.
  if (!other || other.kind === kind) return null;
  if (isElapsed ? other.at.getTime() < t : other.at.getTime() > t) return null;

  const direction: HorizonDirection = isElapsed ? "countdown" : "elapsed";
  const seconds = Math.floor(Math.abs(other.at.getTime() - t) / 1000);
  return {
    label: LABELS[direction][other.kind],
    direction,
    crossing: other.at,
    crossingKind: other.kind,
    seconds,
    ...format(seconds),
  };
}

/** Why `instantFromHorizonTimeWithin` found no instant. */
export type HorizonMiss =
  /** The duration is longer than every phase its label could belong to. */
  | "overrun"
  /** Valid readings exist, but none lands inside the window. */
  | "outside";

/**
 * The instant within `[start, end)` that a label and duration name, searching
 * every sun cycle that could reach the window rather than one given cycle.
 *
 * This is how a reading is pinned to a calendar date when the caller's date is
 * not a sun cycle — a viewer's local day, say, which the night phase straddles:
 * `6:00 pastset` on a given day can only mean the small hours after the
 * previous evening's sunset, since that same evening's sunset plus six hours
 * is tomorrow. The window is plain instants so this module never has to know
 * the caller's time zone.
 *
 * A reading can land inside the window twice. Crossings drift a minute or two
 * a day, so a cycle's instants are not exactly 24 hours apart, and near either
 * edge of a day (or across a 25-hour DST day) the same label and duration
 * match an instant at each end. Both are valid; `near` picks the one closest
 * to it, so a caller can keep the instant it was already showing. Without it,
 * the earlier wins.
 *
 * A reading floored to `resolutionSeconds` names a span, not an instant:
 * `2:03 pastset` at minute resolution is any moment from 2:03:00 to 2:03:59
 * past sunset. Matching tests that span against the window, then clamps into
 * it, so a reading taken at exactly midnight — whose floored duration puts its
 * nominal instant a few seconds into the day before — still resolves to it.
 */
export function instantFromHorizonTimeWithin(
  label: HorizonLabel,
  seconds: number,
  coordinates: HorizonCoordinates,
  {
    start,
    end,
    near,
    resolutionSeconds = 1,
  }: {
    start: Date;
    end: Date;
    /** Absent or undefined for no preference. */
    near?: Date | undefined;
    resolutionSeconds?: number;
  },
): { instant: Date } | { miss: HorizonMiss } {
  let anyValid = false;
  const matches: Date[] = [];
  for (const date of solarDatesReaching(start, end, coordinates.longitude)) {
    const instant = instantFromHorizonTime(
      { date, label, seconds },
      coordinates,
    );
    if (!instant) continue;
    anyValid = true;

    // The span runs forward from an elapsed reading's instant, and back from a
    // countdown's, because flooring shortened the duration in both cases.
    const t = instant.getTime();
    const span = resolutionSeconds * 1000;
    const [from, to] =
      label === "pastrise" || label === "pastset"
        ? [t, t + span]
        : [t - span + 1, t + 1];
    if (to <= start.getTime() || from >= end.getTime()) continue;
    matches.push(
      new Date(Math.min(Math.max(t, start.getTime()), end.getTime() - 1)),
    );
  }

  if (matches.length === 0) return { miss: anyValid ? "outside" : "overrun" };
  const distance = (d: Date) =>
    near ? Math.abs(d.getTime() - near.getTime()) : d.getTime();
  return {
    instant: matches.reduce((best, d) =>
      distance(d) < distance(best) ? d : best,
    ),
  };
}

/**
 * The stretches of daytime that fall within `[start, end)`, clipped to it —
 * for drawing a day's light and dark. Like `instantFromHorizonTimeWithin`, the
 * window is plain instants, so the caller's own day can be passed whatever its
 * zone or length.
 *
 * Null when any cycle reaching the window lacks a crossing (see `isCrossing`):
 * under midnight sun, an empty list would claim a day of unbroken night.
 */
export function daylightWithin(
  { start, end }: { start: Date; end: Date },
  coordinates: HorizonCoordinates,
): { from: Date; to: Date }[] | null {
  const spans: { from: Date; to: Date }[] = [];
  for (const date of solarDatesReaching(start, end, coordinates.longitude)) {
    const cycle = sunCycleOn(date, coordinates);
    if (!cycle) return null;
    const from = Math.max(cycle.sunrise.getTime(), start.getTime());
    const to = Math.min(cycle.sunset.getTime(), end.getTime());
    if (from < to) spans.push({ from: new Date(from), to: new Date(to) });
  }
  return spans;
}

/** The light a moment falls in, by where the sun is. */
export type DaylightPhase = "day" | "goldenHour" | "twilight" | "night";

/** Each phase but night, from the top, with the elevation in degrees the sun
    has to be above for it, and the `getTimes` keys of its floor's crossings. */
const DAYLIGHT_FLOORS: {
  phase: DaylightPhase;
  angle: number;
  rise: string;
  set: string;
}[] = [
  { phase: "day", angle: 6, rise: "goldenHourEnd", set: "goldenHour" },
  { phase: "goldenHour", angle: CROSSING_ALTITUDE, rise: RISE, set: SET },
  { phase: "twilight", angle: -12, rise: "nauticalDawn", set: "nauticalDusk" },
];

/** suncalc's refraction, Meeus 16.4, in radians for an altitude in radians,
    which `getPosition` adds to the sun's geometric altitude and doesn't
    export. */
const refraction = (h: number) =>
  0.0002967 /
  Math.tan(Math.max(h, 0) + 0.00312536 / (Math.max(h, 0) + 0.08901179));

/**
 * The sun's geometric elevation in degrees, refraction taken back out of
 * `getPosition`'s apparent one: the floors are geometric, as `getTimes`'
 * angles are, and as the kits' `SunCalc.altitude` is. A few rounds of
 * subtracting the refraction at the last guess settle well within a
 * millionth of a degree.
 */
function geometricElevation(
  instant: Date,
  { latitude, longitude }: HorizonCoordinates,
): number {
  const apparent =
    (getPosition(instant, latitude, longitude).altitude * Math.PI) / 180;
  let h = apparent;
  for (let i = 0; i < 4; i++) h = apparent - refraction(h);
  return (h * 180) / Math.PI;
}

/** The phase of the light at `instant`. */
export function daylightPhase(
  instant: Date,
  coordinates: HorizonCoordinates,
): DaylightPhase {
  const elevation = geometricElevation(instant, coordinates);
  return DAYLIGHT_FLOORS.find((f) => elevation > f.angle)?.phase ?? "night";
}

/**
 * `[start, end)` cut into day, golden hour, twilight and night, in order,
 * each ending where the next begins: day while the sun is more than 6° up,
 * golden hour from there down to Horizon Time's own crossing, twilight from
 * there to the end of nautical twilight, 12° down, and night under that. So
 * golden hour gives way to twilight exactly at the crossings a timeline
 * marks. Near the poles a stretch can run all day, and a summer night that
 * never sinks 12° is all twilight.
 *
 * This is the specification for `Daylight.zones` in the iOS kit and
 * `Daylight.kt` on Android, which came first: it cuts at every floor's
 * crossings on the solar days the window touches, with one to spare either
 * side, and names each stretch by the sun's height at its middle.
 */
export function daylightZones(
  { start, end }: { start: Date; end: Date },
  coordinates: HorizonCoordinates,
): { phase: DaylightPhase; from: Date; to: Date }[] {
  const from = start.getTime();
  const to = end.getTime();
  const cuts = new Set<number>();
  for (let day = from - DAY_MS; day <= to + DAY_MS; day += DAY_MS) {
    const result = getTimes(
      new Date(day),
      coordinates.latitude,
      coordinates.longitude,
    );
    for (const { rise, set } of DAYLIGHT_FLOORS)
      for (const cut of [result[rise], result[set]])
        if (cut instanceof Date && !Number.isNaN(cut.getTime())) {
          const t = cut.getTime();
          if (from < t && t < to) cuts.add(t);
        }
  }
  const edges = [from, ...[...cuts].sort((a, b) => a - b), to];
  const zones: { phase: DaylightPhase; from: Date; to: Date }[] = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const [a, b] = [edges[i]!, edges[i + 1]!];
    if (a >= b) continue;
    const phase = daylightPhase(new Date((a + b) / 2), coordinates);
    const last = zones.at(-1);
    if (last?.phase === phase) last.to = new Date(b);
    else zones.push({ phase, from: new Date(a), to: new Date(b) });
  }
  return zones;
}
