/**
 * A fake of the few Google Calendar API endpoints the extension's service
 * worker calls, for the end-to-end test, served over HTTP on localhost with
 * the CORS headers Google's own API sends. It keeps events in memory and
 * behaves as the real one does in what the extension relies on:
 *
 * - events: get, insert, patch (private properties merged, a null removing
 *   one), delete, and list by a private property;
 * - a repeat's occurrences: `instances` expands DAILY and WEEKLY rules (with
 *   BYDAY, UNTIL and COUNT) at the series' clock time in its own zone, as
 *   Google keeps a repeat's local time across daylight saving; an occurrence
 *   is `<series>_<start in UTC>`, carries the series' properties, and a
 *   patch or deletion of one is kept as an exception to it.
 *
 * Anything else answers 404, so a request the extension isn't expected to
 * make fails loudly. `requests` logs every call, for checks on what was
 * written.
 */
import { createServer } from "node:http";
import { instantAt, wallClock } from "../src/zoned.ts";

const stamp = (ms) =>
  new Date(ms)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const at = (time) => Date.parse(time.dateTime ?? time.date);
const DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

function mergeEvent(event, change) {
  const merged = { ...event, ...change };
  if (change.extendedProperties?.private) {
    const own = { ...(event.extendedProperties?.private ?? {}) };
    for (const [key, value] of Object.entries(
      change.extendedProperties.private,
    ))
      if (value === null) delete own[key];
      else own[key] = value;
    merged.extendedProperties = { private: own };
  }
  return merged;
}

/** Each start the series' rule gives up to `until`, in order. */
function starts(series, until) {
  const rule = (series.recurrence ?? []).find((r) => r.startsWith("RRULE:"));
  const first = at(series.start);
  if (!rule) return [first];
  const parts = Object.fromEntries(
    rule
      .slice(6)
      .split(";")
      .map((p) => p.split("=")),
  );
  const zone = series.start.timeZone ?? "UTC";
  const { date, hours } = wallClock(first, zone);
  const end = parts.UNTIL
    ? Date.parse(
        parts.UNTIL.replace(
          /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/,
          "$1-$2-$3T$4:$5:$6Z",
        ),
      )
    : Infinity;
  const count = parts.COUNT ? Number(parts.COUNT) : Infinity;
  const weekday = (d) =>
    DAYS[new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay()];
  const byDay =
    parts.FREQ === "WEEKLY"
      ? (parts.BYDAY?.split(",") ?? [weekday(date)])
      : null;
  const result = [];
  for (let i = 0; i < 800 && result.length < count; i++) {
    const day = new Date(Date.UTC(date.year, date.month - 1, date.day + i));
    const d = {
      year: day.getUTCFullYear(),
      month: day.getUTCMonth() + 1,
      day: day.getUTCDate(),
    };
    if (byDay && !byDay.includes(weekday(d))) continue;
    const t = instantAt(d, hours, zone);
    if (t > end || t >= until) break;
    result.push(t);
  }
  return result;
}

/** The account's own calendar, which `primary` names. */
export const PRIMARY = "me@example.com";

export async function fakeCalendarApi() {
  /** calendarId → id → event. */
  const calendars = new Map();
  /** series id → original start → { change } | { cancelled: true }. */
  const exceptions = new Map();
  const requests = [];
  let next = 1;

  const calendar = (named) => {
    const id = named === "primary" ? PRIMARY : named;
    if (!calendars.has(id)) calendars.set(id, new Map());
    return calendars.get(id);
  };

  function occurrence(series, original) {
    const length = at(series.end) - at(series.start);
    const base = {
      ...series,
      id: `${series.id}_${stamp(original)}`,
      recurringEventId: series.id,
      originalStartTime: {
        dateTime: iso(original),
        timeZone: series.start.timeZone,
      },
      start: { dateTime: iso(original), timeZone: series.start.timeZone },
      end: {
        dateTime: iso(original + length),
        timeZone: series.start.timeZone,
      },
    };
    delete base.recurrence;
    const exception = exceptions.get(series.id)?.get(original);
    if (exception?.cancelled) return { ...base, status: "cancelled" };
    return exception ? mergeEvent(base, exception.change) : base;
  }

  /** The event or occurrence an ID names. */
  function find(calendarId, id) {
    const events = calendar(calendarId);
    if (events.has(id)) return { event: events.get(id) };
    const match = /^(.+)_(\d{8}T\d{6}Z)$/.exec(id);
    const series = match && events.get(match[1]);
    if (!series) return null;
    const original = Date.parse(
      match[2].replace(
        /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/,
        "$1-$2-$3T$4:$5:$6Z",
      ),
    );
    return { series, original, event: occurrence(series, original) };
  }

  const server = createServer(async (req, res) => {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE",
    };
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      return res.end();
    }
    const send = (status, body) => {
      res.writeHead(status, { ...cors, "Content-Type": "application/json" });
      res.end(body === undefined ? "" : JSON.stringify(body));
    };
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : undefined;
    const url = new URL(req.url, "http://localhost");
    requests.push({ method: req.method, path: url.pathname, body });
    if (req.headers.authorization !== "Bearer e2e-token")
      return send(401, { error: "unauthorized" });

    const match =
      /^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/([^/]+))?(\/instances)?$/.exec(
        url.pathname,
      );
    if (!match) return send(404, { error: "no such endpoint" });
    const calendarId = decodeURIComponent(match[1]);
    const id = match[2] && decodeURIComponent(match[2]);
    const events = calendar(calendarId);

    if (!id && req.method === "GET") {
      const [key, value] = (
        url.searchParams.get("privateExtendedProperty") ?? "="
      ).split("=");
      return send(200, {
        items: [...events.values()].filter(
          (e) =>
            e.status !== "cancelled" &&
            e.extendedProperties?.private?.[key] === value,
        ),
      });
    }
    if (!id && req.method === "POST") {
      const event = { id: `ev${next++}`, status: "confirmed", ...body };
      events.set(event.id, event);
      return send(200, event);
    }
    const found = id && find(calendarId, id);
    if (!found) return send(404, { error: "not found" });

    if (match[3] && req.method === "GET") {
      const from = Date.parse(url.searchParams.get("timeMin"));
      const to = Date.parse(url.searchParams.get("timeMax"));
      return send(200, {
        items: starts(found.event, to)
          .map((t) => occurrence(found.event, t))
          .filter((o) => at(o.end) > from && at(o.start) < to),
      });
    }
    if (req.method === "GET") return send(200, found.event);
    if (req.method === "PATCH") {
      if (found.series) {
        const kept = exceptions.get(found.series.id) ?? new Map();
        const previous = kept.get(found.original)?.change ?? {};
        kept.set(found.original, { change: mergeEvent(previous, body) });
        exceptions.set(found.series.id, kept);
        return send(200, occurrence(found.series, found.original));
      }
      const merged = mergeEvent(found.event, body);
      events.set(id, merged);
      return send(200, merged);
    }
    if (req.method === "DELETE") {
      if (found.series) {
        const kept = exceptions.get(found.series.id) ?? new Map();
        kept.set(found.original, { cancelled: true });
        exceptions.set(found.series.id, kept);
      } else events.delete(id);
      return send(204);
    }
    return send(404, { error: "no such method" });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    base: `http://127.0.0.1:${port}/calendar/v3`,
    requests,
    /** Puts an event straight into a calendar, as Calendar's own UI would. */
    seed(calendarId, event) {
      const stored = { id: `ev${next++}`, status: "confirmed", ...event };
      calendar(calendarId).set(stored.id, stored);
      return stored;
    },
    get: (calendarId, id) => find(calendarId, id)?.event ?? null,
    all: (calendarId) => [...calendar(calendarId).values()],
    occurrences: (calendarId, id, to) => {
      const series = calendar(calendarId).get(id);
      return starts(series, to).map((t) => occurrence(series, t));
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
