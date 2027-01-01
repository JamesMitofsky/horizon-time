/**
 * Google Calendar's API, for the service worker alone: the content script
 * never holds a token, and asks the worker to act for it (`calendar.ts`).
 *
 * The extension asks for `calendar.events.owned`, the narrowest scope that
 * lets it read and write events: only on calendars the person owns, and
 * nothing of their calendar list, settings or anyone else's calendars. The
 * token is Chrome's (`chrome.identity.getAuthToken`), for the account the
 * Chrome profile is signed in to, with the OAuth client the build writes into
 * the manifest; a build without one has no `identity` permission, and
 * everything here reports itself unavailable.
 *
 * The end-to-end test builds with `__API_BASE__` pointing at a fake of the
 * few endpoints used, and `__E2E_TOKEN__` in place of Chrome's sign-in,
 * which no test can drive.
 */
import * as z from "zod/mini";

declare const __API_BASE__: string;
declare const __E2E_TOKEN__: string;

const BASE = __API_BASE__;

const EventTime = z.object({
  dateTime: z.optional(z.string()),
  date: z.optional(z.string()),
  timeZone: z.optional(z.string()),
});

/** An event as the API gives it, with only the fields used here: checked on
    the way in, so a field the code reads is the type it says. Unknown
    fields are dropped. */
const CalendarEventSchema = z.object({
  id: z.string(),
  status: z.optional(z.enum(["confirmed", "tentative", "cancelled"])),
  summary: z.optional(z.string()),
  start: EventTime,
  end: EventTime,
  recurrence: z.optional(z.array(z.string())),
  recurringEventId: z.optional(z.string()),
  originalStartTime: z.optional(z.omit(EventTime, { timeZone: true })),
  attendees: z.optional(z.array(z.unknown())),
  extendedProperties: z.optional(
    z.object({ private: z.optional(z.record(z.string(), z.string())) }),
  ),
  htmlLink: z.optional(z.string()),
});
export type CalendarEvent = z.infer<typeof CalendarEventSchema>;

/** One page of a list. Its events are checked one by one (`pages`), so one
    the schema can't read is skipped rather than failing the whole list. */
const PageSchema = z.object({
  items: z.optional(z.array(z.unknown())),
  nextPageToken: z.optional(z.string()),
});

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Whether this build can reach Calendar at all. */
export const apiAvailable = () =>
  Boolean(__E2E_TOKEN__ || chrome.runtime.getManifest().oauth2?.client_id);

/** A token for the signed-in account. Not having one, whether the person
    hasn't connected or has revoked it, is a 401 like an expired one. */
async function token(interactive: boolean): Promise<string> {
  if (__E2E_TOKEN__) return __E2E_TOKEN__;
  try {
    const result = await chrome.identity.getAuthToken({ interactive });
    if (result.token) return result.token;
  } catch (error) {
    throw new ApiError(
      401,
      error instanceof Error ? error.message : String(error),
    );
  }
  throw new ApiError(401, "No token");
}

/** Whether a token can be had without asking the person. */
export async function isConnected(): Promise<boolean> {
  if (!apiAvailable()) return false;
  try {
    await token(false);
    return true;
  } catch {
    return false;
  }
}

/** Asks the person to let the extension reach their calendar. */
export async function connect(): Promise<boolean> {
  if (!apiAvailable()) return false;
  try {
    await token(true);
    return true;
  } catch {
    return false;
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * One request, with the token. A 401 means the cached token has expired or
 * been revoked: it's dropped and the request tried once more with a fresh
 * one. Rate limits (429, or 403 with a rate-limit reason) back off
 * exponentially, as Google asks, up to five tries.
 */
async function request<S extends z.ZodMiniType>(
  method: string,
  path: string,
  schema: S,
  { body, query }: { body?: unknown; query?: Record<string, string> } = {},
): Promise<z.output<S>> {
  const url = new URL(`${BASE}${path}`);
  for (const [key, value] of Object.entries(query ?? {}))
    url.searchParams.append(key, value);
  let refreshed = false;
  for (let attempt = 0; ; attempt++) {
    const bearer = await token(false);
    const response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${bearer}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.ok) {
      const json: unknown =
        response.status === 204 ? undefined : await response.json();
      const parsed = schema.safeParse(json);
      // A 502, as a gateway answers when what's behind it replied with
      // something it can't use.
      if (!parsed.success)
        throw new ApiError(502, `Unexpected response: ${parsed.error.message}`);
      return parsed.data;
    }
    const text = await response.text();
    if (response.status === 401 && !refreshed && !__E2E_TOKEN__) {
      refreshed = true;
      await chrome.identity.removeCachedAuthToken({ token: bearer });
      continue;
    }
    const rateLimited =
      response.status === 429 ||
      (response.status === 403 && /rateLimitExceeded|userRateLimit/.test(text));
    if (rateLimited && attempt < 4) {
      await wait(2 ** attempt * 1000 + Math.random() * 1000);
      continue;
    }
    throw new ApiError(response.status, text);
  }
}

const events = (calendarId: string) =>
  `/calendars/${encodeURIComponent(calendarId)}/events`;

export const getEvent = (calendarId: string, eventId: string) =>
  request(
    "GET",
    `${events(calendarId)}/${encodeURIComponent(eventId)}`,
    CalendarEventSchema,
  );

export const insertEvent = (
  calendarId: string,
  event: Record<string, unknown>,
) => request("POST", events(calendarId), CalendarEventSchema, { body: event });

/** Changes only the fields given; private properties given are merged into
    the event's, a null removing one. */
export const patchEvent = (
  calendarId: string,
  eventId: string,
  change: Record<string, unknown>,
) =>
  request(
    "PATCH",
    `${events(calendarId)}/${encodeURIComponent(eventId)}`,
    CalendarEventSchema,
    { body: change },
  );

export const deleteEvent = (calendarId: string, eventId: string) =>
  request(
    "DELETE",
    `${events(calendarId)}/${encodeURIComponent(eventId)}`,
    z.unknown(),
  ).then(() => undefined);

async function pages(
  path: string,
  query: Record<string, string>,
): Promise<CalendarEvent[]> {
  const items: CalendarEvent[] = [];
  let pageToken: string | undefined;
  do {
    const page = await request("GET", path, PageSchema, {
      query: { ...query, ...(pageToken ? { pageToken } : {}) },
    });
    for (const item of page.items ?? []) {
      const event = CalendarEventSchema.safeParse(item);
      if (event.success) items.push(event.data);
      else
        console.warn(
          "Skipped an event the API gave in an unexpected shape",
          event.error,
        );
    }
    pageToken = page.nextPageToken;
  } while (pageToken);
  return items;
}

/** The occurrences of a repeat that start within `[from, to)`. */
export const instances = (
  calendarId: string,
  eventId: string,
  from: number,
  to: number,
) =>
  pages(`${events(calendarId)}/${encodeURIComponent(eventId)}/instances`, {
    timeMin: new Date(from).toISOString(),
    timeMax: new Date(to).toISOString(),
    maxResults: "250",
  });

/** Every event carrying `key: value` among its private properties, repeats
    as one event each. */
export const eventsWithPrivate = (
  calendarId: string,
  key: string,
  value: string,
) =>
  pages(events(calendarId), {
    privateExtendedProperty: `${key}=${value}`,
    singleEvents: "false",
    maxResults: "250",
  });
