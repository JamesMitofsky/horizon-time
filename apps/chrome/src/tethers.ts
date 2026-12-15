/**
 * Keeping Google Calendar events to the sun, with no DOM and no network: what
 * the service worker's keeper (`calendar.ts`) decides, and what the event sheet
 * writes. The iOS app's `TetheredEvent` and `SunTetherKeeper` do the same
 * for EventKit; the arithmetic underneath is the spec's own
 * (`@horizon-time/core/sun-tether`), so an anchor means the same instant on
 * every platform.
 *
 * Calendars hold only clock times, so a tethered event carries what's needed
 * to find its sun time again in its own private extended properties, which
 * Google keeps on the event for this extension's user alone and which travel
 * with it to every browser they sign in to:
 *
 * - `horizonTimeTether: "1"`, the marker the keeper lists them by;
 * - `horizonTimeAnchor`, the anchor as JSON (`TetherRecord`);
 * - on an occurrence of a repeat, `horizonTimePlaced`: the start the keeper
 *   last wrote, in Unix milliseconds, or `held` where the person changed that
 *   occurrence alone. An occurrence whose start isn't the one placed has
 *   been moved by the person in Calendar, and is never moved again.
 *
 * The iOS app keeps its tethers in a file of its own, which EventKit can't
 * see these properties beside, so an event tethered in one isn't known to
 * the other: each keeps only its own.
 */
import {
  isHorizonCoordinates,
  parseCalendarDate,
  type CalendarDate,
  type HorizonCoordinates,
} from "@horizon-time/core";
import {
  anchorInstant,
  anchorLabel,
  captureAnchor,
  parseSunAnchor,
  type SunAnchor,
  type SunTether,
} from "@horizon-time/core/sun-tether";
import { addDays, wallClock } from "./zoned.ts";

export const TETHER_KEY = "horizonTimeTether";
export const ANCHOR_KEY = "horizonTimeAnchor";
export const PLACED_KEY = "horizonTimePlaced";
/** An occurrence the person changed alone, which the keeper leaves be. */
export const HELD = "held";

/** How far ahead the keeper places a repeat's occurrences. Shorter than the
    iOS app's year, as each is a request to Google: three months covers any
    stretch the browser is likely to stay closed. */
export const KEEP_AHEAD_DAYS = 90;

/** What a tethered event carries: `TetheredEvent` in the iOS kit. */
export interface TetherRecord {
  v: 1;
  anchor: SunAnchor;
  /** Where the event's sun is read: where the person was when tethering it,
      so travelling doesn't move their events. */
  coordinates: HorizonCoordinates;
  /** The date of the sun cycle holding `start`, `YYYY-MM-DD`. */
  date: string;
  /** The clock start the anchor stands for, in Unix milliseconds: a one-time
      event's as last seen, a repeat's first. */
  start: number;
}

export const formatDate = ({ year, month, day }: CalendarDate) =>
  `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

/** A record for an event starting at `start`, or null where the sun doesn't
    cross the horizon around it. */
export function tetherAt(
  start: number,
  tether: SunTether,
  coordinates: HorizonCoordinates,
): TetherRecord | null {
  const captured = captureAnchor(start, tether, coordinates);
  return (
    captured && {
      v: 1,
      anchor: captured.anchor,
      coordinates,
      date: formatDate(captured.date),
      start,
    }
  );
}

export function readRecord(
  properties: Record<string, string> | undefined,
): TetherRecord | null {
  const json = properties?.[ANCHOR_KEY];
  if (properties?.[TETHER_KEY] !== "1" || !json) return null;
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  return parseRecord(value);
}

/* A record is read from an event's properties, which anything holding the
   person's token can write, and an older or newer build may have: checked
   field by field, so a malformed one is left alone rather than moving the
   event to a NaN start. */
function parseRecord(value: unknown): TetherRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const { v, anchor, coordinates, date, start } = value as Partial<
    Record<keyof TetherRecord, unknown>
  >;
  const parsedAnchor = parseSunAnchor(anchor);
  if (
    v !== 1 ||
    !parsedAnchor ||
    !isHorizonCoordinates(coordinates) ||
    typeof date !== "string" ||
    !parseCalendarDate(date) ||
    typeof start !== "number" ||
    !Number.isFinite(start)
  )
    return null;
  return {
    v,
    anchor: parsedAnchor,
    coordinates: {
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
    },
    date,
    start,
  };
}

/** The private properties that tether an event, or that untether it, where
    Google takes a null as removing a key. */
export function tetherProperties(
  record: TetherRecord | null,
): Record<string, string | null> {
  return record
    ? { [TETHER_KEY]: "1", [ANCHOR_KEY]: JSON.stringify(record) }
    : { [TETHER_KEY]: null, [ANCHOR_KEY]: null };
}

/** Whole days from `from`'s date to `to`'s, on the clock in `timeZone`. */
export function clockDaysBetween(from: number, to: number, timeZone: string) {
  const a = wallClock(from, timeZone).date;
  const b = wallClock(to, timeZone).date;
  return Math.round(
    (Date.UTC(b.year, b.month - 1, b.day) -
      Date.UTC(a.year, a.month - 1, a.day)) /
      86_400_000,
  );
}

/** Where the anchor falls on the date `clock` is on, `TetheredEvent.sunStart`
    in the iOS kit: the start an event, or occurrence, on that date should
    have. Null where that date has no sunrise or sunset. */
export function sunStart(
  record: TetherRecord,
  clock: number,
  timeZone: string,
): number | null {
  const recorded = parseCalendarDate(record.date);
  if (!recorded) return null;
  const date = addDays(
    recorded,
    clockDaysBetween(record.start, clock, timeZone),
  );
  return anchorInstant(record.anchor, date, record.coordinates);
}

/** Whether two instants are at the same time of day on the clock, whatever
    their dates: how a move to another date is told from a change of time. */
export function isAtSameTime(a: number, b: number, timeZone: string) {
  const seconds = (t: number) => wallClock(t, timeZone).hours * 3600;
  return Math.abs(seconds(a) - seconds(b)) < 60;
}

/** What to do about a one-time event the calendar now has starting at
    `current`: `TetheredEvent.change` in the iOS kit. */
export type Change =
  | { kind: "none" }
  /** Its date changed and not its time: move it to keep to the sun. */
  | { kind: "retime"; start: number; record: TetherRecord }
  /** Its time was changed, which is the person choosing a new place in the
      cycle: take the anchor afresh there. */
  | { kind: "recapture"; record: TetherRecord };

export function oneTimeChange(
  record: TetherRecord,
  current: number,
  timeZone: string,
): Change {
  if (Math.abs(current - record.start) < 60_000) return { kind: "none" };
  const start = isAtSameTime(current, record.start, timeZone)
    ? sunStart(record, current, timeZone)
    : null;
  const recorded = parseCalendarDate(record.date);
  if (start !== null && recorded) {
    const days = clockDaysBetween(record.start, current, timeZone);
    return {
      kind: "retime",
      start,
      record: {
        ...record,
        date: formatDate(addDays(recorded, days)),
        start,
      },
    };
  }
  // Left as it was where the sun doesn't cross around the new time.
  const fresh = tetherAt(current, record.anchor.tether, record.coordinates);
  return fresh ? { kind: "recapture", record: fresh } : { kind: "none" };
}

/** An occurrence of a repeat, as the keeper sees it. */
export interface Occurrence {
  id: string;
  /** Where the rule puts it. */
  original: number;
  start: number;
  end: number;
  placed: string | undefined;
}

/** Where an occurrence should start, or null to leave it: it was moved or
    changed by the person, it's already where it belongs, or its date has no
    sun to keep to. */
export function placeOccurrence(
  record: TetherRecord,
  occurrence: Occurrence,
  timeZone: string,
): number | null {
  const { placed, start, original } = occurrence;
  if (placed === HELD) return null;
  // Placed before and since moved by the person, or never placed and not
  // where the rule put it: either way, theirs.
  if (placed !== undefined ? Number(placed) !== start : start !== original)
    return null;
  const wanted = sunStart(record, original, timeZone);
  return wanted === null || Math.abs(wanted - start) < 1000 ? null : wanted;
}

// MARK: Repeats

/** The repeats the sheet offers, as Calendar writes them. */
export const REPEATS = {
  never: null,
  daily: "RRULE:FREQ=DAILY",
  weekdays: "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
  weekly: "RRULE:FREQ=WEEKLY",
} as const;
export type Repeat = keyof typeof REPEATS | "custom";

/** Which of the sheet's repeats an event's recurrence is; `custom` for any
    other, which the sheet keeps as it was. */
export function repeatOf(recurrence: string[] | undefined): Repeat {
  const lines = recurrence ?? [];
  const rules = lines.filter((r) => r.startsWith("RRULE:"));
  const [only] = rules;
  if (only === undefined) return "never";
  if (rules.length > 1 || lines.length !== rules.length) return "custom";
  // A weekly rule naming only its own weekday, as Calendar writes "Weekly
  // on Tuesday", is the plain weekly repeat.
  const rule = only.replace(/;BYDAY=(MO|TU|WE|TH|FR|SA|SU)$/, "");
  for (const [name, value] of Object.entries(REPEATS))
    if (value === rule || value === only) return name as Repeat;
  return "custom";
}

/** `recurrence` ending before `instant`: its rules' end replaced by an
    UNTIL a second earlier, as Calendar does to split a series for "this and
    following events". */
export function endBefore(recurrence: string[], instant: number): string[] {
  const until = new Date(instant - 1000)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  return recurrence.map((line) =>
    line.startsWith("RRULE:")
      ? `${line
          .split(";")
          .filter((part) => !/^(UNTIL|COUNT)=/.test(part))
          .join(";")};UNTIL=${until}`
      : line,
  );
}

/** The label words a tie is named by: `Pastrise`, as `SunAnchor.tie` names
    them in the iOS app. */
export function tieName(anchor: SunAnchor): string {
  const { position } = anchor;
  if ("fraction" in position)
    return `Percent through the ${position.fraction.daytime ? "daytime" : "nighttime"}`;
  const { mark, seconds } = position.offset;
  if (anchor.tether === "reading") {
    const label = anchorLabel(mark, seconds);
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  const names = {
    sunrise: "sunrise",
    nextSunrise: "sunrise",
    solarNoon: "solar noon",
    sunset: "sunset",
    solarMidnight: "solar midnight",
  };
  return `Distance to ${names[mark]}`;
}
