/**
 * Which event a chip in Calendar's grid stands for. Calendar's markup is
 * undocumented; what's relied on here is what extensions reading it have long
 * agreed on and what Calendar's own event links carry (their `eid`): a chip's
 * `data-eventid` is base64 of the event's ID and its calendar's ID with a
 * space between, the calendar's domain sometimes cut to a letter (`@m` for
 * gmail.com, `@g` for a secondary calendar's group.calendar.google.com, `@v`
 * for a group.v.calendar.google.com one). A value that doesn't decode so is
 * taken as an event ID on the primary calendar, and the API says whether
 * it's one.
 */
const DOMAINS: Record<string, string> = {
  m: "gmail.com",
  g: "group.calendar.google.com",
  v: "group.v.calendar.google.com",
};

export interface EventRef {
  calendarId: string;
  eventId: string;
}

export function decodeEventId(raw: string): EventRef {
  try {
    const base64 = raw.replace(/-/g, "+").replace(/_/g, "/");
    const text = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
    const [eventId, calendar, ...rest] = text.split(" ");
    const at = calendar?.indexOf("@") ?? -1;
    if (
      calendar !== undefined &&
      eventId !== undefined &&
      rest.length === 0 &&
      /^[\w-]+$/.test(eventId) &&
      at > 0
    ) {
      const user = calendar.slice(0, at);
      const domain = calendar.slice(at + 1);
      return { eventId, calendarId: `${user}@${DOMAINS[domain] ?? domain}` };
    }
  } catch {
    // Not base64: taken as it is, below.
  }
  return { eventId: raw, calendarId: "primary" };
}

export const encodeEventId = ({ eventId, calendarId }: EventRef) =>
  btoa(`${eventId} ${calendarId}`).replace(/=+$/, "");
