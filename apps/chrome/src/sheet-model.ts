/**
 * What the event sheet edits, with no DOM: each end of an event as a date on
 * Calendar's clock and a Horizon Time reading on it, with the clock beneath,
 * as the iOS app's event sheet has them.
 *
 * Calendar's days run midnight to midnight on its clock, so a reading is
 * pinned to a date the way core's `instantFromHorizonTimeWithin` was made
 * for: `6:00 pastset` on a Wednesday is the small hours after Tuesday's
 * sunset, since Wednesday's sunset plus six hours is Thursday. Any label is
 * accepted for any moment in its phase, so `5:00 tilset` and `2:00
 * pastrise` both name a midday; a reading shown is the one `horizonTime`
 * gives, from the nearer crossing.
 *
 * Where the sun doesn't cross the horizon on a date, the end is a clock
 * time there instead.
 */
import {
  horizonTime,
  instantFromHorizonTimeWithin,
  type CalendarDate,
  type HorizonCoordinates,
  type HorizonLabel,
  type HorizonMiss,
} from "@horizon-time/core";
import {
  captureAnchor,
  SUN_TETHERS,
  type SunTether,
} from "@horizon-time/core/sun-tether";
import { tieName } from "./tethers.ts";
import { addDays, instantAt, wallClock } from "./zoned.ts";

/** One end of an event, as the sheet's fields hold it. */
export type End =
  | {
      kind: "horizon";
      date: CalendarDate;
      label: HorizonLabel;
      hours: number;
      minutes: number;
    }
  | { kind: "clock"; date: CalendarDate; hours: number; minutes: number };

/** The labels in the order a day reads them, for the sheet's menu. */
export const LABEL_ORDER: HorizonLabel[] = [
  "tilrise",
  "pastrise",
  "tilset",
  "pastset",
];

/** `instant` as the sheet shows it: its date on Calendar's clock and its
    reading, or the clock where there's no reading. */
export function endAt(
  instant: number,
  coordinates: HorizonCoordinates,
  timeZone: string,
): End {
  const { date, hours } = wallClock(instant, timeZone);
  const reading = horizonTime(new Date(instant), coordinates);
  if (!reading) {
    const total = Math.round(hours * 60);
    return {
      kind: "clock",
      date,
      hours: Math.floor(total / 60),
      minutes: total % 60,
    };
  }
  const total = Math.floor(reading.seconds / 60);
  return {
    kind: "horizon",
    date,
    label: reading.label,
    hours: Math.floor(total / 60),
    minutes: total % 60,
  };
}

/** Calendar's day for `date`: midnight to midnight on its clock. */
export const clockDay = (date: CalendarDate, timeZone: string) => ({
  start: instantAt(date, 0, timeZone),
  end: instantAt(addDays(date, 1), 0, timeZone),
});

/**
 * The instant an end names, to a whole second, or why there's none. A count
 * up is rounded up and a count down down, so the whole minutes it reads
 * stay whole once Calendar has dropped the milliseconds: a second short of
 * `2:00 pastrise` would read `1:59`. `near` picks between two instants a
 * reading can name on one date, keeping the one already shown.
 */
export function resolveEnd(
  end: End,
  coordinates: HorizonCoordinates,
  timeZone: string,
  near?: number,
): { instant: number } | { miss: HorizonMiss } {
  if (end.kind === "clock")
    return {
      instant: instantAt(end.date, end.hours + end.minutes / 60, timeZone),
    };
  const day = clockDay(end.date, timeZone);
  const found = instantFromHorizonTimeWithin(
    end.label,
    (end.hours * 60 + end.minutes) * 60,
    coordinates,
    {
      start: new Date(day.start),
      end: new Date(day.end),
      near: near === undefined ? undefined : new Date(near),
      resolutionSeconds: 60,
    },
  );
  if ("miss" in found) return found;
  const t = found.instant.getTime();
  const elapsed = end.label === "pastrise" || end.label === "pastset";
  // A count down is taken half a second short of its crossing as well, as
  // the iOS sheet does: the crossing itself reads as past it.
  const rounded = elapsed
    ? Math.ceil(t / 1000) * 1000
    : Math.floor((t - 500) / 1000) * 1000;
  return { instant: Math.min(Math.max(rounded, day.start), day.end - 1000) };
}

/** Whether the sun crosses the horizon on `date` at all, which decides
    whether its ends are entered as readings. */
export function hasReadings(
  date: CalendarDate,
  coordinates: HorizonCoordinates,
  timeZone: string,
): boolean {
  const { start, end } = clockDay(date, timeZone);
  for (let t = start; t < end; t += 3 * 3_600_000)
    if (horizonTime(new Date(t), coordinates)) return true;
  return false;
}

/** What an event starting at `start` can be tied to, by name, as the iOS
    sheet's "Tied to" offers: each tether's tie there, then the clock. */
export function ties(
  start: number,
  coordinates: HorizonCoordinates | null,
): { value: SunTether | "clock"; name: string }[] {
  const sun = coordinates
    ? SUN_TETHERS.flatMap((tether) => {
        const captured = captureAnchor(start, tether, coordinates);
        return captured
          ? [{ value: tether, name: tieName(captured.anchor) }]
          : [];
      })
    : [];
  // The reading first: an event entered as Horizon Time keeps it.
  sun.sort(
    (a, b) => Number(b.value === "reading") - Number(a.value === "reading"),
  );
  return [...sun, { value: "clock", name: "Clock" }];
}

/**
 * Calendar's own editor, filled in, for a build that can't reach its API:
 * the event's times are the ones worked out here, and Calendar saves it.
 * Its parameters aren't documented by Google, only long relied on: `dates`
 * in UTC, `ctz` the zone shown, `recur` a rule.
 */
export function editorUrl(
  base: string,
  {
    summary,
    start,
    end,
    timeZone,
    rule,
  }: {
    summary: string;
    start: number;
    end: number;
    timeZone: string;
    rule: string | null;
  },
): string {
  const stamp = (t: number) =>
    new Date(t)
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "");
  const url = new URL(base);
  url.searchParams.set("text", summary);
  url.searchParams.set("dates", `${stamp(start)}/${stamp(end)}`);
  url.searchParams.set("ctz", timeZone);
  if (rule) url.searchParams.set("recur", rule);
  return url.toString();
}
