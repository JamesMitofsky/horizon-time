/**
 * A shared moment as a calendar event, in the two forms a reader can add it
 * by: an iCalendar file (RFC 5545), which Apple Calendar, Outlook and most
 * others open, and Google Calendar's event-template link, which is how Google
 * takes an event from outside — it has no file import on a phone.
 *
 * Both are built from one `MomentEvent`, so the two can't describe the moment
 * differently.
 */
import { formatCoordinates } from "./coordinates";
import { momentReadings, type HorizonMoment } from "./horizon-moment";
import { clockName } from "./time-zone-name";
import { gmtOffsetName } from "./zoned-time";

/** A moment is an instant, but a calendar event needs a span to be drawn as
    more than a sliver, so it is given the length a calendar app picks for an
    event made by tapping a slot. */
const EVENT_MINUTES = 30;

interface MomentEvent {
  start: Date;
  end: Date;
  title: string;
  description: string;
  /** The shared moment's own page, which the event links back to. */
  url: string;
}

function momentEvent(moment: HorizonMoment, url: string): MomentEvent {
  const { horizonPair, localTime } = momentReadings(moment);
  return {
    start: moment.at,
    end: new Date(moment.at.getTime() + EVENT_MINUTES * 60_000),
    title: `${horizonPair} · Horizon Time`,
    description:
      `${horizonPair} at ${formatCoordinates(moment.latitude, moment.longitude)}` +
      ` — ${localTime} (${clockName(moment.timeZone, moment.at, gmtOffsetName(moment.at, moment.timeZone))}).\n\n${url}`,
    url,
  };
}

/** `20261006T201500Z`: UTC, to the second, the form both iCalendar and
    Google's `dates` take. In UTC rather than the sender's zone, so the file
    needs no VTIMEZONE block and every calendar shows it in its reader's own
    zone. */
const utcStamp = (at: Date) =>
  at
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z")
    .replace(/[-:]/g, "");

/** An iCalendar TEXT value, escaped (RFC 5545 §3.3.11). */
const icsText = (value: string) =>
  value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");

/** A content line folded to 75 octets (RFC 5545 §3.1). Counted in UTF-8
    bytes, not characters — the degree sign is two — and broken only between
    characters, so no multi-byte character is split across a fold. */
function foldLine(line: string): string {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let current = "";
  let octets = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    // Continuation lines start with a space, which counts toward their 75.
    const limit = parts.length === 0 ? 75 : 74;
    if (octets + size > limit) {
      parts.push(current);
      current = "";
      octets = 0;
    }
    current += char;
    octets += size;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

/** The moment as an `.ics` file's contents. `now` stamps when the file was
    made, as iCalendar requires. */
export function momentIcs(
  moment: HorizonMoment,
  url: string,
  now: Date,
): string {
  const event = momentEvent(moment, url);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Horizon Time//Shared moment//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    /* The same for every file made from one moment, so adding it twice
       updates the event rather than duplicating it. */
    `UID:${moment.at.getTime()}_${moment.latitude}_${moment.longitude}@${new URL(url).host}`,
    `DTSTAMP:${utcStamp(now)}`,
    `DTSTART:${utcStamp(event.start)}`,
    `DTEND:${utcStamp(event.end)}`,
    `SUMMARY:${icsText(event.title)}`,
    `DESCRIPTION:${icsText(event.description)}`,
    `URL:${event.url}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  // CRLF throughout, the trailing one included: the format requires it.
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

/** Google Calendar's link for adding the moment, which opens its new-event
    form filled in. */
export function momentGoogleCalendarUrl(
  moment: HorizonMoment,
  url: string,
): string {
  const event = momentEvent(moment, url);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates: `${utcStamp(event.start)}/${utcStamp(event.end)}`,
    details: event.description,
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}
