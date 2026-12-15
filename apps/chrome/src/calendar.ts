/**
 * What the service worker does in Google Calendar for the event sheet and the
 * popover card, which ask by message (`CalendarRequest`) since only the
 * worker holds a token, and the keeper that holds tethered events to the
 * sun, the worker's counterpart of the iOS app's `SunTetherKeeper`.
 *
 * Saving follows Calendar's own rules for repeats, as the iOS app does: a
 * change to one occurrence is to it alone or from it on; a change to the
 * repeat or to what it's tied to is only from it on; and from it on splits
 * the series where it is, the earlier part ending the second before.
 */
import type { SunTether } from "@horizon-time/core/sun-tether";
import {
  apiAvailable,
  ApiError,
  connect,
  deleteEvent,
  eventsWithPrivate,
  getEvent,
  insertEvent,
  instances,
  isConnected,
  patchEvent,
  type CalendarEvent,
} from "./api.ts";
import { readSettings } from "./settings.ts";
import {
  endBefore,
  HELD,
  KEEP_AHEAD_DAYS,
  oneTimeChange,
  PLACED_KEY,
  placeOccurrence,
  readRecord,
  repeatOf,
  REPEATS,
  TETHER_KEY,
  tetherAt,
  tetherProperties,
  type Repeat,
  type TetherRecord,
} from "./tethers.ts";
import { browserTimeZone, isValidTimeZone } from "./zoned.ts";

/** What the sheet edits. Times are Unix milliseconds. */
export interface EventFields {
  summary: string;
  start: number;
  end: number;
  /** The zone the event's times are written in, Calendar's. */
  timeZone: string;
  /** `custom` keeps whatever repeat the event had. */
  repeat: Repeat;
  /** What the event is tied to; null for the clock. */
  tether: SunTether | null;
}

/** An event as the sheet and the popover card need it. */
export interface EventView {
  calendarId: string;
  id: string;
  summary: string;
  start: number;
  end: number;
  timeZone: string;
  repeat: Repeat;
  /** The series an occurrence belongs to. */
  seriesId: string | null;
  /** Whether this is a repeat's first occurrence, or the series itself. */
  isFirst: boolean;
  tether: SunTether | null;
  hasAttendees: boolean;
  allDay: boolean;
}

/** Which part of a repeat a change or deletion is for. */
export type Scope = "event" | "following";

export type Target =
  { kind: "new" } | { kind: "event"; calendarId: string; eventId: string };

export type CalendarRequest =
  | { type: "calendar"; op: "status" }
  | { type: "calendar"; op: "connect" }
  | { type: "calendar"; op: "get"; calendarId: string; eventId: string }
  | {
      type: "calendar";
      op: "save";
      target: Target;
      fields: EventFields;
      scope: Scope;
    }
  | { type: "calendar"; op: "delete"; target: Target; scope: Scope }
  | { type: "calendar"; op: "keep" };

export type CalendarReply =
  | { ok: true; available: boolean; connected: boolean }
  | { ok: true; event: EventView }
  | { ok: true }
  | { ok: false; status: number; error: string };

/** The calendar the sheet creates events in, as `primary` names it. */
export const NEW_EVENTS_CALENDAR = "primary";
/** The calendars holding events the keeper looks after. */
const TETHERED_CALENDARS = "tetheredCalendars";

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

async function tetheredCalendars(): Promise<string[]> {
  const stored: unknown = (await chrome.storage.local.get(TETHERED_CALENDARS))[
    TETHERED_CALENDARS
  ];
  return isStringArray(stored) && stored.length > 0
    ? stored
    : [NEW_EVENTS_CALENDAR];
}

async function rememberCalendar(calendarId: string) {
  const known = await tetheredCalendars();
  if (!known.includes(calendarId))
    await chrome.storage.local.set({
      [TETHERED_CALENDARS]: [...known, calendarId],
    });
}

const instant = (time: { dateTime?: string; date?: string } | undefined) =>
  time?.dateTime
    ? Date.parse(time.dateTime)
    : time?.date
      ? Date.parse(time.date)
      : NaN;

const dateTime = (ms: number, timeZone: string) => ({
  dateTime: new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z"),
  timeZone,
});

async function fallbackZone() {
  const { timeZone } = await readSettings();
  return timeZone && isValidTimeZone(timeZone) ? timeZone : browserTimeZone();
}

const zoneOf = async (event: CalendarEvent) =>
  event.start.timeZone && isValidTimeZone(event.start.timeZone)
    ? event.start.timeZone
    : fallbackZone();

/** The tether a new or changed event gets: taken at its start, from where
    the person is now. */
async function recordFor(
  tether: SunTether | null,
  start: number,
): Promise<TetherRecord | null> {
  if (!tether) return null;
  const { place } = await readSettings();
  if (!place) return null;
  return tetherAt(start, tether, {
    latitude: place.latitude,
    longitude: place.longitude,
  });
}

async function view(
  calendarId: string,
  event: CalendarEvent,
): Promise<EventView> {
  const series = event.recurringEventId
    ? await getEvent(calendarId, event.recurringEventId)
    : null;
  const source = series ?? event;
  // An occurrence carries its series' properties, but read the series' own
  // where it doesn't.
  const record =
    readRecord(event.extendedProperties?.private) ??
    readRecord(series?.extendedProperties?.private);
  const start = instant(event.start);
  return {
    calendarId,
    id: event.id,
    summary: event.summary ?? "",
    start,
    end: instant(event.end),
    timeZone: await zoneOf(event),
    repeat: repeatOf(source.recurrence),
    seriesId: series?.id ?? (event.recurrence ? event.id : null),
    isFirst:
      !series || instant(series.start) === instant(event.originalStartTime),
    tether:
      event.extendedProperties?.private?.[PLACED_KEY] === HELD
        ? null
        : (record?.anchor.tether ?? null),
    hasAttendees: (event.attendees?.length ?? 0) > 0,
    allDay: Boolean(event.start.date),
  };
}

/** The new fields as a change to an event, its tether's properties among
    them where `record` is given or `untether` asks. */
function change(
  fields: EventFields,
  record: TetherRecord | null,
  extra: Record<string, unknown> = {},
) {
  return {
    summary: fields.summary,
    start: dateTime(fields.start, fields.timeZone),
    end: dateTime(fields.end, fields.timeZone),
    extendedProperties: { private: tetherProperties(record) },
    ...extra,
  };
}

const recurrenceFor = (repeat: Repeat, current: string[] | undefined) =>
  repeat === "custom"
    ? (current ?? [])
    : REPEATS[repeat]
      ? [REPEATS[repeat]]
      : [];

async function save(
  target: Target,
  fields: EventFields,
  scope: Scope,
): Promise<void> {
  const record = await recordFor(fields.tether, fields.start);

  if (target.kind === "new") {
    const recurrence = recurrenceFor(fields.repeat, undefined);
    const created = await insertEvent(NEW_EVENTS_CALENDAR, {
      ...change(fields, record),
      ...(recurrence.length ? { recurrence } : {}),
    });
    if (record) await afterTethering(NEW_EVENTS_CALENDAR, created);
    return;
  }

  const { calendarId, eventId } = target;
  const event = await getEvent(calendarId, eventId);
  const masterId =
    event.recurringEventId ?? (event.recurrence ? event.id : null);

  if (!masterId) {
    // A one-time event, which may become a repeat.
    const recurrence = recurrenceFor(fields.repeat, undefined);
    const saved = await patchEvent(
      calendarId,
      eventId,
      change(fields, record, recurrence.length ? { recurrence } : {}),
    );
    if (record) await afterTethering(calendarId, saved);
    return;
  }

  if (scope === "event" && event.recurringEventId) {
    // This occurrence alone, which the keeper then leaves where it's put.
    await patchEvent(calendarId, eventId, {
      summary: fields.summary,
      start: dateTime(fields.start, fields.timeZone),
      end: dateTime(fields.end, fields.timeZone),
      extendedProperties: { private: { [PLACED_KEY]: HELD } },
    });
    return;
  }

  const master = await getEvent(calendarId, masterId);
  const original = event.recurringEventId
    ? instant(event.originalStartTime)
    : instant(master.start);
  const recurrence = recurrenceFor(fields.repeat, master.recurrence);

  if (original <= instant(master.start)) {
    // From the first occurrence on is the whole series.
    const saved = await patchEvent(
      calendarId,
      masterId,
      change(fields, record, { recurrence }),
    );
    if (record) await afterTethering(calendarId, saved);
    return;
  }

  // From an occurrence after the first: the series ends before it, and a new
  // one starts there.
  await patchEvent(calendarId, masterId, {
    recurrence: endBefore(master.recurrence ?? [], original),
  });
  const rest = recurrence.map((line) => line.replace(/;COUNT=\d+/, ""));
  const created = await insertEvent(calendarId, {
    ...change(fields, record),
    ...(rest.length ? { recurrence: rest } : {}),
  });
  if (record) await afterTethering(calendarId, created);
}

async function remove(target: Target, scope: Scope) {
  if (target.kind === "new") return;
  const { calendarId, eventId } = target;
  const event = await getEvent(calendarId, eventId);
  if (!event.recurringEventId || scope === "event")
    return deleteEvent(calendarId, eventId);
  const master = await getEvent(calendarId, event.recurringEventId);
  const original = instant(event.originalStartTime);
  if (original <= instant(master.start))
    return deleteEvent(calendarId, master.id);
  await patchEvent(calendarId, master.id, {
    recurrence: endBefore(master.recurrence ?? [], original),
  });
}

async function afterTethering(calendarId: string, event: CalendarEvent) {
  await rememberCalendar(calendarId);
  if (event.recurrence) await keepSeries(calendarId, event);
}

// MARK: The keeper

/**
 * Holds a repeat's occurrences to the sun from yesterday to
 * `KEEP_AHEAD_DAYS` on: each where its anchor falls on its date, unless the
 * person moved or changed it alone. Where the series itself was given a new
 * time in Calendar, the anchor is taken afresh there first.
 */
async function keepSeries(calendarId: string, series: CalendarEvent) {
  let record = readRecord(series.extendedProperties?.private);
  if (!record) return;
  const zone = await zoneOf(series);
  const first = instant(series.start);
  const moved = oneTimeChange(record, first, zone);
  if (moved.kind === "recapture" || moved.kind === "retime") {
    // The series' own start isn't moved: the person set it.
    record =
      moved.kind === "recapture"
        ? moved.record
        : (tetherAt(first, record.anchor.tether, record.coordinates) ?? record);
    await patchEvent(calendarId, series.id, {
      extendedProperties: { private: tetherProperties(record) },
    });
  }
  const now = Date.now();
  const occurrences = await instances(
    calendarId,
    series.id,
    now - 86_400_000,
    now + KEEP_AHEAD_DAYS * 86_400_000,
  );
  for (const occurrence of occurrences) {
    if (occurrence.status === "cancelled") continue;
    const start = instant(occurrence.start);
    const end = instant(occurrence.end);
    const wanted = placeOccurrence(
      record,
      {
        id: occurrence.id,
        original: instant(occurrence.originalStartTime),
        start,
        end,
        placed: occurrence.extendedProperties?.private?.[PLACED_KEY],
      },
      zone,
    );
    if (wanted === null) continue;
    await patchEvent(calendarId, occurrence.id, {
      start: dateTime(wanted, zone),
      end: dateTime(wanted + (end - start), zone),
      extendedProperties: { private: { [PLACED_KEY]: String(wanted) } },
    });
  }
}

/** Holds a one-time event to the sun after the person moved it in
    Calendar: to another date, it keeps to the sun there; to another time,
    that's its new place in the cycle. */
async function keepOneTime(calendarId: string, event: CalendarEvent) {
  const record = readRecord(event.extendedProperties?.private);
  if (!record) return;
  const start = instant(event.start);
  const decision = oneTimeChange(record, start, await zoneOf(event));
  if (decision.kind === "none") return;
  const zone = await zoneOf(event);
  await patchEvent(calendarId, event.id, {
    ...(decision.kind === "retime"
      ? {
          start: dateTime(decision.start, zone),
          end: dateTime(decision.start + (instant(event.end) - start), zone),
        }
      : {}),
    extendedProperties: { private: tetherProperties(decision.record) },
  });
}

let keeping: Promise<void> | null = null;

/** Looks after every tethered event, one pass at a time. */
export function keepAll(): Promise<void> {
  keeping ??= (async () => {
    try {
      if (!(await isConnected())) return;
      for (const calendarId of await tetheredCalendars()) {
        let tethered: CalendarEvent[];
        try {
          tethered = await eventsWithPrivate(calendarId, TETHER_KEY, "1");
        } catch (error) {
          console.warn("Horizon Time: can't list", calendarId, error);
          continue;
        }
        for (const event of tethered)
          try {
            if (event.status === "cancelled") continue;
            if (event.recurrence) await keepSeries(calendarId, event);
            else await keepOneTime(calendarId, event);
          } catch (error) {
            console.warn("Horizon Time: can't keep", event.id, error);
          }
      }
    } finally {
      keeping = null;
    }
  })();
  return keeping;
}

/** Answers the content script. */
export async function handle(request: CalendarRequest): Promise<CalendarReply> {
  try {
    switch (request.op) {
      case "status":
        return {
          ok: true,
          available: apiAvailable(),
          connected: await isConnected(),
        };
      case "connect":
        return {
          ok: true,
          available: apiAvailable(),
          connected: await connect(),
        };
      case "get": {
        const event = await getEvent(request.calendarId, request.eventId);
        return { ok: true, event: await view(request.calendarId, event) };
      }
      case "save":
        await save(request.target, request.fields, request.scope);
        return { ok: true };
      case "delete":
        await remove(request.target, request.scope);
        return { ok: true };
      case "keep":
        await keepAll();
        return { ok: true };
    }
  } catch (error) {
    return {
      ok: false,
      status: error instanceof ApiError ? error.status : 0,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
