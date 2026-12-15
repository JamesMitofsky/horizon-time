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
declare const __API_BASE__: string;
declare const __E2E_TOKEN__: string;

const BASE = __API_BASE__;

/** An event as the API gives it, with only the fields used here. */
export interface CalendarEvent {
  id: string;
  status?: "confirmed" | "tentative" | "cancelled";
  summary?: string;
  start: { dateTime?: string; date?: string; timeZone?: string };
  end: { dateTime?: string; date?: string; timeZone?: string };
  recurrence?: string[];
  recurringEventId?: string;
  originalStartTime?: { dateTime?: string; date?: string };
  attendees?: unknown[];
  extendedProperties?: { private?: Record<string, string> };
  htmlLink?: string;
}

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
async function request<T>(
  method: string,
  path: string,
  { body, query }: { body?: unknown; query?: Record<string, string> } = {},
): Promise<T> {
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
    if (response.ok)
      return (response.status === 204 ? undefined : await response.json()) as T;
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
  request<CalendarEvent>(
    "GET",
    `${events(calendarId)}/${encodeURIComponent(eventId)}`,
  );

export const insertEvent = (
  calendarId: string,
  event: Record<string, unknown>,
) => request<CalendarEvent>("POST", events(calendarId), { body: event });

/** Changes only the fields given; private properties given are merged into
    the event's, a null removing one. */
export const patchEvent = (
  calendarId: string,
  eventId: string,
  change: Record<string, unknown>,
) =>
  request<CalendarEvent>(
    "PATCH",
    `${events(calendarId)}/${encodeURIComponent(eventId)}`,
    { body: change },
  );

export const deleteEvent = (calendarId: string, eventId: string) =>
  request<void>(
    "DELETE",
    `${events(calendarId)}/${encodeURIComponent(eventId)}`,
  );

async function pages<T>(
  path: string,
  query: Record<string, string>,
): Promise<T[]> {
  const items: T[] = [];
  let pageToken: string | undefined;
  do {
    const page = await request<{ items?: T[]; nextPageToken?: string }>(
      "GET",
      path,
      { query: { ...query, ...(pageToken ? { pageToken } : {}) } },
    );
    items.push(...(page.items ?? []));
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
  pages<CalendarEvent>(
    `${events(calendarId)}/${encodeURIComponent(eventId)}/instances`,
    {
      timeMin: new Date(from).toISOString(),
      timeMax: new Date(to).toISOString(),
      maxResults: "250",
    },
  );

/** Every event carrying `key: value` among its private properties, repeats
    as one event each. */
export const eventsWithPrivate = (
  calendarId: string,
  key: string,
  value: string,
) =>
  pages<CalendarEvent>(events(calendarId), {
    privateExtendedProperty: `${key}=${value}`,
    singleEvents: "false",
    maxResults: "250",
  });
